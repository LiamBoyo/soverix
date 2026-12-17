// SPDX-License-Identifier: AGPL-3.0-or-later

//! The pixel icon library of the server tags: categories, icons and their color variants.

use super::{API_PATH, PAGE_PATH, snowflake};
use crate::{
    api::client::{AdminApiClient, ApiError},
    middleware::{
        auth::AuthContext,
        flash::{self, FlashData},
    },
    state::AppState,
    templates::pages::soverix_guild_tags::icons::{
        ICON_MAX_BYTES, ICON_NAME_MAX_CHARS, ICONS_PER_UPLOAD,
    },
};
use axum::{
    Form, Router,
    extract::{DefaultBodyLimit, Multipart, State},
    response::Response,
    routing::post,
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use reqwest::Method;
use serde::Deserialize;
use serde_json::{Map, Value, json};

const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
const MAX_LISTED_NAMES: usize = 5;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/soverix-guild-tags/icon-categories",
            post(create_category),
        )
        .route(
            "/soverix-guild-tags/icon-categories/update",
            post(update_category),
        )
        .route(
            "/soverix-guild-tags/icon-categories/delete",
            post(delete_category),
        )
        .route("/soverix-guild-tags/icons", post(upload_icons))
        .route("/soverix-guild-tags/icons/update", post(update_icon))
        .route("/soverix-guild-tags/icons/delete", post(delete_icon))
        .route("/soverix-guild-tags/icons/variants", post(upload_variants))
        .route(
            "/soverix-guild-tags/icons/variants/update",
            post(update_variant),
        )
        .route(
            "/soverix-guild-tags/icons/variants/delete",
            post(delete_variant),
        )
        .layer(DefaultBodyLimit::max(
            ICONS_PER_UPLOAD * (ICON_MAX_BYTES + 1024) + 64 * 1024,
        ))
}

#[derive(Debug, Deserialize)]
struct IconForm {
    #[serde(default)]
    category_id: String,
    #[serde(default)]
    icon_id: String,
    #[serde(default)]
    variant_id: String,
    #[serde(default)]
    name: String,
    #[serde(default, rename = "move")]
    direction: String,
    #[serde(default)]
    make_default: bool,
}

/// `iron_sword-02.png` becomes `Iron Sword 02`.
fn icon_name(file_name: &str) -> String {
    let file = file_name.rsplit(['/', '\\']).next().unwrap_or_default();
    let stem = file.rsplit_once('.').map_or(file, |(stem, _)| stem);
    let name = stem
        .split(|c: char| c.is_whitespace() || matches!(c, '_' | '-' | '.'))
        .filter(|word| !word.is_empty())
        .map(|word| {
            let mut chars = word.chars();
            chars.next().map_or_else(String::new, |first| {
                first.to_uppercase().chain(chars).collect()
            })
        })
        .collect::<Vec<String>>()
        .join(" ");
    let name: String = name.chars().take(ICON_NAME_MAX_CHARS).collect();
    let name = name.trim();
    if name.is_empty() {
        "Icon".to_owned()
    } else {
        name.to_owned()
    }
}

#[derive(Debug, Default)]
struct IconUpload {
    /// The category for new icons, the icon for color variants.
    target_id: String,
    images: Vec<Value>,
    rejected: Vec<String>,
}

async fn read_upload(mut multipart: Multipart) -> Result<IconUpload, &'static str> {
    const TOO_LARGE: &str = "The upload is too large or not valid. Upload fewer icons at once";
    let mut upload = IconUpload::default();
    while let Some(field) = multipart.next_field().await.map_err(|_| TOO_LARGE)? {
        match field.name() {
            Some("target_id") => {
                upload.target_id = field.text().await.map_err(|_| TOO_LARGE)?;
            }
            Some("images") => {
                let name = icon_name(field.file_name().unwrap_or_default());
                let bytes = field.bytes().await.map_err(|_| TOO_LARGE)?;
                if bytes.is_empty() {
                    continue;
                }
                if bytes.len() > ICON_MAX_BYTES || !bytes.starts_with(PNG_SIGNATURE) {
                    upload.rejected.push(name);
                    continue;
                }
                let image = format!("data:image/png;base64,{}", STANDARD.encode(&bytes));
                upload.images.push(json!({"name": name, "image": image}));
            }
            _ => {}
        }
    }
    if upload.images.len() > ICONS_PER_UPLOAD {
        return Err("Upload at most 50 icons at once");
    }
    if upload.images.is_empty() {
        return Err("Choose at least one PNG image of up to 128 KB");
    }
    Ok(upload)
}

#[derive(Debug, Deserialize)]
struct UploadResult {
    added: usize,
    rejected: Vec<String>,
}

fn upload_flash(added: usize, rejected: &[String]) -> FlashData {
    if rejected.is_empty() {
        return FlashData::success(format!("Images added: {added}"));
    }
    let mut names = rejected
        .iter()
        .take(MAX_LISTED_NAMES)
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    if rejected.len() > MAX_LISTED_NAMES {
        names.push_str(", …");
    }
    FlashData::error(format!(
        "Images added: {added}. Not added: {} ({names}). Use still PNG images of up to 128 KB and 512 by 512 pixels",
        rejected.len()
    ))
}

/// Goes back to the editor of the icon, or to the whole page.
fn go_back(state: &AppState, icon_id: Option<&str>, flash: FlashData) -> Response {
    let config = state.config();
    let query = icon_id.map_or_else(String::new, |id| format!("?icon_id={id}"));
    let back = format!("{}{PAGE_PATH}{query}", config.base_path);
    flash::redirect_with_flash(&back, flash, config.secure_cookies())
}

fn failure(error: &ApiError) -> FlashData {
    tracing::warn!(%error, "admin API request failed: guild tag icon action");
    FlashData::error(error.refusal_message("The change could not be saved"))
}

async fn call(
    state: &AppState,
    auth: &AuthContext,
    method: Method,
    path: &str,
    body: Option<&Value>,
    success: &'static str,
) -> Result<FlashData, FlashData> {
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.session);
    client
        .send::<Value, Value>(method, &format!("{API_PATH}{path}"), body, None)
        .await
        .map(|_| FlashData::success(success))
        .map_err(|error| failure(&error))
}

fn bad_id(state: &AppState) -> Response {
    go_back(state, None, FlashData::error("Unknown icon or category"))
}

async fn create_category(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<IconForm>,
) -> Response {
    let body = json!({"name": form.name.trim()});
    let result = call(
        &state,
        &auth.0,
        Method::POST,
        "/icon-categories",
        Some(&body),
        "Category created",
    )
    .await;
    go_back(&state, None, result.unwrap_or_else(|flash| flash))
}

async fn update_category(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<IconForm>,
) -> Response {
    let Some(id) = snowflake(&form.category_id) else {
        return bad_id(&state);
    };
    let body = match form.direction.as_str() {
        direction @ ("up" | "down") => json!({"move": direction}),
        _ => json!({"name": form.name.trim()}),
    };
    let path = format!("/icon-categories/{id}");
    let result = call(
        &state,
        &auth.0,
        Method::PATCH,
        &path,
        Some(&body),
        "Category saved",
    )
    .await;
    go_back(&state, None, result.unwrap_or_else(|flash| flash))
}

async fn delete_category(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<IconForm>,
) -> Response {
    let Some(id) = snowflake(&form.category_id) else {
        return bad_id(&state);
    };
    let path = format!("/icon-categories/{id}");
    let result = call(
        &state,
        &auth.0,
        Method::DELETE,
        &path,
        None,
        "Category deleted",
    )
    .await;
    go_back(&state, None, result.unwrap_or_else(|flash| flash))
}

async fn upload(
    state: &AppState,
    auth: &AuthContext,
    path: &str,
    body: &Value,
    mut rejected: Vec<String>,
) -> FlashData {
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.session);
    let result: Result<UploadResult, ApiError> = client
        .send(Method::POST, &format!("{API_PATH}{path}"), Some(body), None)
        .await;
    match result {
        Ok(result) => {
            rejected.extend(result.rejected);
            upload_flash(result.added, &rejected)
        }
        Err(error) => failure(&error),
    }
}

async fn upload_icons(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    multipart: Multipart,
) -> Response {
    let form = match read_upload(multipart).await {
        Ok(form) => form,
        Err(message) => return go_back(&state, None, FlashData::error(message)),
    };
    let Some(id) = snowflake(&form.target_id) else {
        return bad_id(&state);
    };
    let body = json!({"category_id": id, "icons": form.images});
    let flash = upload(&state, &auth.0, "/icons", &body, form.rejected).await;
    go_back(&state, None, flash)
}

async fn upload_variants(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    multipart: Multipart,
) -> Response {
    let form = match read_upload(multipart).await {
        Ok(form) => form,
        Err(message) => return go_back(&state, None, FlashData::error(message)),
    };
    let Some(id) = snowflake(&form.target_id) else {
        return bad_id(&state);
    };
    let body = json!({"variants": form.images});
    let path = format!("/icons/{id}/variants");
    let flash = upload(&state, &auth.0, &path, &body, form.rejected).await;
    go_back(&state, Some(id), flash)
}

async fn update_icon(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<IconForm>,
) -> Response {
    let (Some(id), Some(category_id)) = (snowflake(&form.icon_id), snowflake(&form.category_id))
    else {
        return bad_id(&state);
    };
    let body = json!({"name": form.name.trim(), "category_id": category_id});
    let path = format!("/icons/{id}");
    let result = call(
        &state,
        &auth.0,
        Method::PATCH,
        &path,
        Some(&body),
        "Icon saved",
    )
    .await;
    go_back(&state, Some(id), result.unwrap_or_else(|flash| flash))
}

async fn delete_icon(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<IconForm>,
) -> Response {
    let Some(id) = snowflake(&form.icon_id) else {
        return bad_id(&state);
    };
    let path = format!("/icons/{id}");
    match call(
        &state,
        &auth.0,
        Method::DELETE,
        &path,
        None,
        "Icon deleted",
    )
    .await
    {
        Ok(flash) => go_back(&state, None, flash),
        Err(flash) => go_back(&state, Some(id), flash),
    }
}

async fn update_variant(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<IconForm>,
) -> Response {
    let (Some(id), Some(variant_id)) = (snowflake(&form.icon_id), snowflake(&form.variant_id))
    else {
        return bad_id(&state);
    };
    let mut body = Map::new();
    if form.make_default {
        body.insert("make_default".to_owned(), json!(true));
    } else {
        body.insert("name".to_owned(), json!(form.name.trim()));
    }
    let path = format!("/icons/{id}/variants/{variant_id}");
    let result = call(
        &state,
        &auth.0,
        Method::PATCH,
        &path,
        Some(&Value::Object(body)),
        "Color variant saved",
    )
    .await;
    go_back(&state, Some(id), result.unwrap_or_else(|flash| flash))
}

async fn delete_variant(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<IconForm>,
) -> Response {
    let (Some(id), Some(variant_id)) = (snowflake(&form.icon_id), snowflake(&form.variant_id))
    else {
        return bad_id(&state);
    };
    let path = format!("/icons/{id}/variants/{variant_id}");
    let result = call(
        &state,
        &auth.0,
        Method::DELETE,
        &path,
        None,
        "Color variant deleted",
    )
    .await;
    go_back(&state, Some(id), result.unwrap_or_else(|flash| flash))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_name_becomes_a_readable_name() {
        assert_eq!(icon_name("iron_sword.png"), "Iron Sword");
        assert_eq!(icon_name("C:\\icons\\iron-sword--02.PNG"), "Iron Sword 02");
        assert_eq!(icon_name("őrült kard.png"), "Őrült Kard");
        assert_eq!(icon_name("pixelHeart"), "PixelHeart");
        assert_eq!(icon_name("__.png"), "Icon");
        assert_eq!(icon_name(""), "Icon");
        assert_eq!(icon_name(&"é".repeat(90)).chars().count(), ICON_NAME_MAX_CHARS);
    }

    #[test]
    fn a_partial_upload_names_only_a_few_images() {
        assert_eq!(upload_flash(2, &[]).flash_type, "success");
        let names: Vec<String> = (1..=9).map(|index| format!("N{index}")).collect();
        let flash = upload_flash(3, &names);
        assert_eq!(flash.flash_type, "error");
        assert!(flash.message.contains("Not added: 9 (N1, N2, N3, N4, N5, …)"));
    }
}
