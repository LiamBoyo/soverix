// SPDX-License-Identifier: AGPL-3.0-or-later

//! The "What's New" window. Every call goes through the admin API, which checks the ACLs and writes the audit log.

use crate::{
    api::client::{AdminApiClient, ApiError},
    middleware::{
        auth::AuthContext,
        csrf,
        flash::{self, FlashData},
        htmx,
    },
    state::AppState,
    templates::pages::soverix_news::{
        COVER_MAX_BYTES, NewsAdminState, NewsEntry, budapest_to_utc, news_entry_page, news_page,
    },
    utils::forms::MultiValueForm,
};
use axum::{
    Form, Router,
    extract::{DefaultBodyLimit, Multipart, Path, Request, State},
    http::HeaderMap,
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use reqwest::Method;
use serde::Deserialize;
use serde_json::{Map, Value, json};

const API_PATH: &str = "/admin/soverix/news";
const PAGE_PATH: &str = "/soverix-news";
const NEW_ENTRY: &str = "new";

pub fn router() -> Router<AppState> {
    Router::new()
        .route(PAGE_PATH, get(page))
        .route("/soverix-news/config", post(set_config))
        .route(
            "/soverix-news/entries/{entry_id}",
            get(entry_page).post(save_entry),
        )
        .route(
            "/soverix-news/entries/{entry_id}/unpublish",
            post(unpublish_entry),
        )
        .route(
            "/soverix-news/entries/{entry_id}/delete",
            post(delete_entry),
        )
        .route(
            "/soverix-news/entries/{entry_id}/cover/remove",
            post(remove_cover),
        )
        .route(
            "/soverix-news/entries/{entry_id}/cover",
            post(upload_cover).layer(DefaultBodyLimit::max(COVER_MAX_BYTES + 64 * 1024)),
        )
}

#[derive(Debug, Deserialize)]
struct ConfigForm {
    #[serde(default)]
    enabled: Option<bool>,
    #[serde(default)]
    popup_gap_days: Option<u32>,
}

async fn load(state: &AppState, auth: &AuthContext) -> Option<NewsAdminState> {
    AdminApiClient::new(state.http_client(), state.config(), &auth.session)
        .get(API_PATH, None)
        .await
        .inspect_err(|error| tracing::warn!(%error, "admin API request failed: news"))
        .ok()
}

async fn send(
    state: &AppState,
    auth: &AuthContext,
    method: Method,
    path: &str,
    body: Option<&Value>,
) -> Result<Value, ApiError> {
    AdminApiClient::new(state.http_client(), state.config(), &auth.session)
        .send(method, &format!("{API_PATH}{path}"), body, None)
        .await
        .inspect_err(|error| tracing::warn!(%error, path, "admin API request failed: news"))
}

/// Opens `path` with a message. The forms are sent by htmx, which would only show the message and stay.
fn open(state: &AppState, headers: &HeaderMap, path: &str, flash: FlashData) -> Response {
    let config = state.config();
    let url = format!("{}{PAGE_PATH}{path}", config.base_path);
    if htmx::is_htmx_request(headers) {
        htmx::navigate_with_flash(&url, &flash, config.secure_cookies())
    } else {
        flash::redirect_with_flash(&url, flash, config.secure_cookies())
    }
}

/// Stays on the page, so nothing that was typed gets lost.
fn refuse(state: &AppState, path: &str, message: impl Into<String>) -> Response {
    let config = state.config();
    let url = format!("{}{PAGE_PATH}{path}", config.base_path);
    flash::redirect_with_flash(&url, FlashData::error(message), config.secure_cookies())
}

fn api_message(error: &ApiError, fallback: &str) -> String {
    error.validation_message().map_or_else(
        || error.refusal_message(fallback),
        |detail| format!("{fallback}: {detail}"),
    )
}

/// The path of an entry. Anything that is not an ID never gets into a URL.
fn entry_path(entry_id: &str) -> Option<String> {
    let valid = !entry_id.is_empty()
        && entry_id.len() <= 64
        && entry_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
    valid.then(|| format!("/entries/{entry_id}"))
}

async fn page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let csrf_token = csrf::get_csrf_token(&request);
    let news = load(&state, &auth.0).await;
    let markup = news_page(state.config(), &auth.0, news.as_ref(), &csrf_token);
    Html(markup.into_string()).into_response()
}

async fn entry_page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(entry_id): Path<String>,
    request: Request,
) -> Response {
    let csrf_token = csrf::get_csrf_token(&request);
    let news = load(&state, &auth.0).await;
    let entry = if entry_id == NEW_ENTRY {
        Some(NewsEntry::default())
    } else {
        news.as_ref()
            .and_then(|news| news.entries.iter().find(|entry| entry.id == entry_id))
            .cloned()
    };
    let (Some(news), Some(entry)) = (news, entry) else {
        return refuse(&state, "", "The entry could not be loaded");
    };
    let markup = news_entry_page(state.config(), &auth.0, &news, &entry, &csrf_token);
    Html(markup.into_string()).into_response()
}

async fn set_config(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    headers: HeaderMap,
    Form(form): Form<ConfigForm>,
) -> Response {
    let mut body = Map::new();
    if let Some(enabled) = form.enabled {
        body.insert("enabled".to_owned(), enabled.into());
    }
    if let Some(days) = form.popup_gap_days {
        body.insert("popup_gap_days".to_owned(), days.into());
    }
    match send(
        &state,
        &auth.0,
        Method::PUT,
        "/config",
        Some(&Value::Object(body)),
    )
    .await
    {
        Ok(_) => open(&state, &headers, "", FlashData::success("Settings saved")),
        Err(error) => refuse(
            &state,
            "",
            api_message(&error, "The settings could not be saved"),
        ),
    }
}

/// Texts have line breaks of one character, like in the client, so the limits mean the same.
fn field(form: &MultiValueForm, key: &str, index: usize) -> String {
    form.values(key)
        .get(index)
        .map(|value| value.replace("\r\n", "\n").trim().to_owned())
        .unwrap_or_default()
}

/// `None`: empty in both languages. Hungarian alone is refused, everyone else would see nothing.
fn localized(en: String, hu: String, what: &str) -> Result<Option<Value>, String> {
    match (en.is_empty(), hu.is_empty()) {
        (true, true) => Ok(None),
        (true, false) => Err(format!("Write the English text too: {what}")),
        (false, true) => Ok(Some(json!({"en": en, "hu": null}))),
        (false, false) => Ok(Some(json!({"en": en, "hu": hu}))),
    }
}

fn entry_request(form: &MultiValueForm) -> Result<Value, String> {
    let text = |name: &str, what: &str| {
        localized(
            field(form, &format!("{name}_en"), 0),
            field(form, &format!("{name}_hu"), 0),
            what,
        )
    };
    let mut sections = Vec::new();
    for (index, kind) in form.values("section_type").iter().enumerate() {
        let part = |name: &str| {
            localized(
                field(form, &format!("section_{name}_en"), index),
                field(form, &format!("section_{name}_hu"), index),
                &format!("section {}", index + 1),
            )
        };
        let custom = kind == "custom";
        let title = if custom { part("title")? } else { None };
        match (part("body")?, title) {
            (None, None) => {}
            (None, Some(_)) => return Err(format!("Section {} has no text", index + 1)),
            (Some(_), None) if custom => {
                return Err(format!("Section {} needs a title", index + 1));
            }
            (Some(body), title) => {
                let color = custom.then(|| field(form, "section_color", index));
                sections.push(json!({"type": kind, "title": title, "color": color, "body": body}));
            }
        }
    }
    Ok(json!({
        "title": text("title", "title")?.ok_or("Write a title")?,
        "intro": text("intro", "introduction")?,
        "cover_alt": text("cover_alt", "description of the cover image")?,
        "sections": sections,
        "release": form.clean("release"),
        "min_client_version": form.clean("min_client_version"),
        "pinned": form.bool_value("pinned"),
        "instant": form.bool_value("instant"),
    }))
}

/// What the pressed button asks for after saving.
fn publish_request(form: &MultiValueForm) -> Result<Option<Value>, &'static str> {
    match form.first("action") {
        Some("publish") => Ok(Some(json!({"publish_at": null}))),
        Some("schedule") => {
            let time = form
                .clean("publish_at")
                .ok_or("Choose when the entry appears")?;
            let time = budapest_to_utc(&time).ok_or("Enter the time as a date and time")?;
            Ok(Some(json!({"publish_at": time})))
        }
        _ => Ok(None),
    }
}

async fn save_entry(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(entry_id): Path<String>,
    headers: HeaderMap,
    request: Request,
) -> Response {
    let Some(page) = entry_path(&entry_id) else {
        return refuse(&state, "", "The entry could not be found");
    };
    let Some(form) = MultiValueForm::from_request(request).await else {
        return refuse(&state, &page, "The text is too long");
    };
    let parsed = entry_request(&form).and_then(|body| Ok((body, publish_request(&form)?)));
    let (body, publish) = match parsed {
        Ok(parsed) => parsed,
        Err(message) => return refuse(&state, &page, message),
    };
    let (method, path) = if entry_id == NEW_ENTRY {
        (Method::POST, "/entries".to_owned())
    } else {
        (Method::PUT, page.clone())
    };
    let saved = match send(&state, &auth.0, method, &path, Some(&body)).await {
        Ok(saved) => saved,
        Err(error) => {
            let message = api_message(&error, "The entry could not be saved");
            return refuse(&state, &page, message);
        }
    };
    let page = saved
        .get("id")
        .and_then(Value::as_str)
        .and_then(entry_path)
        .unwrap_or_default();
    let Some(publish) = publish else {
        return open(&state, &headers, &page, FlashData::success("Entry saved"));
    };
    let path = format!("{page}/publish");
    let flash = match send(&state, &auth.0, Method::POST, &path, Some(&publish)).await {
        Ok(entry) if entry.get("status").and_then(Value::as_str) == Some("scheduled") => {
            FlashData::success("Entry saved and scheduled")
        }
        Ok(_) => FlashData::success("Entry published"),
        Err(error) => FlashData::error(api_message(&error, "Saved, but not published")),
    };
    open(&state, &headers, &page, flash)
}

/// A change without a form of its own. `after`: the page to open, by default that of the entry.
async fn change_entry(
    state: &AppState,
    auth: &AuthContext,
    headers: &HeaderMap,
    entry_id: &str,
    (method, path): (Method, &str),
    after: Option<&str>,
    (done, failed): (&str, &str),
) -> Response {
    let Some(page) = entry_path(entry_id) else {
        return refuse(state, "", failed);
    };
    match send(state, auth, method, &format!("{page}{path}"), None).await {
        Ok(_) => open(
            state,
            headers,
            after.unwrap_or(&page),
            FlashData::success(done),
        ),
        Err(error) => refuse(state, &page, api_message(&error, failed)),
    }
}

async fn unpublish_entry(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(entry_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let call = (Method::POST, "/unpublish");
    let texts = (
        "The entry is a draft again",
        "The entry could not be taken back",
    );
    change_entry(&state, &auth.0, &headers, &entry_id, call, None, texts).await
}

async fn delete_entry(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(entry_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let call = (Method::DELETE, "");
    let texts = ("Entry deleted", "The entry could not be deleted");
    change_entry(&state, &auth.0, &headers, &entry_id, call, Some(""), texts).await
}

async fn remove_cover(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(entry_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let call = (Method::DELETE, "/cover");
    let texts = (
        "Cover image removed",
        "The cover image could not be removed",
    );
    change_entry(&state, &auth.0, &headers, &entry_id, call, None, texts).await
}

async fn read_image(mut multipart: Multipart) -> Option<Vec<u8>> {
    while let Some(field) = multipart.next_field().await.ok()? {
        if field.name() == Some("image") {
            let bytes = field.bytes().await.ok()?;
            return (!bytes.is_empty() && bytes.len() <= COVER_MAX_BYTES).then(|| bytes.to_vec());
        }
    }
    None
}

async fn upload_cover(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(entry_id): Path<String>,
    headers: HeaderMap,
    multipart: Multipart,
) -> Response {
    let Some(page) = entry_path(&entry_id) else {
        return refuse(&state, "", "The entry could not be found");
    };
    let Some(image) = read_image(multipart).await else {
        return refuse(&state, &page, "Choose an image of up to 8 MB");
    };
    let body = json!({"image": STANDARD.encode(image)});
    let path = format!("{page}/cover");
    match send(&state, &auth.0, Method::PUT, &path, Some(&body)).await {
        Ok(_) => open(
            &state,
            &headers,
            &page,
            FlashData::success("Cover image saved"),
        ),
        Err(error) => refuse(
            &state,
            &page,
            api_message(&error, "The cover image could not be saved"),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn form(fields: &[(&str, &str)]) -> MultiValueForm {
        let body = url::form_urlencoded::Serializer::new(String::new())
            .extend_pairs(fields)
            .finish();
        MultiValueForm::parse(body.as_bytes())
    }

    const TITLE: [(&str, &str); 2] = [("title_en", " News "), ("title_hu", "")];

    fn section<'a>(
        kind: &'a str,
        title: &'a str,
        en: &'a str,
        hu: &'a str,
    ) -> [(&'a str, &'a str); 6] {
        [
            ("section_type", kind),
            ("section_title_en", title),
            ("section_title_hu", ""),
            ("section_color", "teal"),
            ("section_body_en", en),
            ("section_body_hu", hu),
        ]
    }

    #[test]
    fn the_form_becomes_an_api_request() {
        let mut fields = TITLE.to_vec();
        fields.extend(section("new", "ignored", "- a\r\n- b", "- á"));
        fields.extend(section("new", "", "", ""));
        fields.extend(section("custom", "Mine", "Text", ""));
        fields.extend([("pinned", "true"), ("release", " 20261229.5 ")]);
        let request = entry_request(&form(&fields)).unwrap();
        assert_eq!(
            request,
            json!({
                "title": {"en": "News", "hu": null},
                "intro": null,
                "cover_alt": null,
                "sections": [
                    {"type": "new", "title": null, "color": null, "body": {"en": "- a\n- b", "hu": "- á"}},
                    {"type": "custom", "title": {"en": "Mine", "hu": null}, "color": "teal", "body": {"en": "Text", "hu": null}},
                ],
                "release": "20261229.5",
                "min_client_version": null,
                "pinned": true,
                "instant": false,
            })
        );
    }

    #[test]
    fn incomplete_texts_are_refused_with_their_place() {
        let refusal = |extra: &[(&str, &str)]| {
            let mut fields = TITLE.to_vec();
            fields.extend_from_slice(extra);
            entry_request(&form(&fields)).unwrap_err()
        };
        assert!(entry_request(&form(&[])).unwrap_err().contains("title"));
        assert!(refusal(&[("intro_hu", "Csak magyar")]).contains("introduction"));
        assert!(refusal(&section("fixed", "", "", "Csak magyar")).contains("section 1"));
        assert!(refusal(&section("custom", "", "Text", "")).contains("Section 1 needs a title"));
        assert!(refusal(&section("custom", "Title", "", "")).contains("Section 1 has no text"));
    }

    #[test]
    fn only_the_publish_buttons_publish() {
        let request = |fields: &[(&str, &str)]| publish_request(&form(fields));
        assert_eq!(
            request(&[("action", "save"), ("publish_at", "2026-12-31T10:00")]),
            Ok(None)
        );
        assert_eq!(request(&[("publish_at", "2026-12-31T10:00")]), Ok(None));
        assert_eq!(
            request(&[("action", "publish"), ("publish_at", "2026-12-31T10:00")]),
            Ok(Some(json!({"publish_at": null})))
        );
        assert_eq!(
            request(&[("action", "schedule"), ("publish_at", "2026-12-31T10:00")]),
            Ok(Some(json!({"publish_at": "2026-12-31T09:00:00Z"})))
        );
        assert!(request(&[("action", "schedule")]).is_err());
        assert!(request(&[("action", "schedule"), ("publish_at", "soon")]).is_err());
    }

    #[test]
    fn only_ids_become_paths() {
        assert_eq!(entry_path("0b-1f").as_deref(), Some("/entries/0b-1f"));
        for bad in ["", "..", "a/b", "a?b", "a%2f"] {
            assert_eq!(entry_path(bad), None);
        }
    }
}
