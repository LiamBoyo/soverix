// SPDX-License-Identifier: AGPL-3.0-or-later

mod icons;

use crate::{
    api::client::{AdminApiClient, ApiError},
    middleware::{
        auth::AuthContext,
        csrf,
        flash::{self, FlashData},
    },
    state::AppState,
    templates::pages::soverix_guild_tags::{GuildTagAdminState, GuildTagDetail, guild_tags_page},
};
use axum::{
    Form, Router,
    extract::{Query, Request, State},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};

const API_PATH: &str = "/admin/soverix/guild-tags";
const PAGE_PATH: &str = "/soverix-guild-tags";

pub fn router() -> Router<AppState> {
    Router::new()
        .route(PAGE_PATH, get(page))
        .route("/soverix-guild-tags/enabled", post(set_enabled))
        .route("/soverix-guild-tags/blocklist", post(add_blocked))
        .route("/soverix-guild-tags/blocklist/remove", post(remove_blocked))
        .route("/soverix-guild-tags/guild", post(set_guild_disabled))
        .route("/soverix-guild-tags/guild/tag", post(assign_tag))
        .route(
            "/soverix-guild-tags/guild/tag/take-back",
            post(take_back_tag),
        )
        .merge(icons::router())
}

#[derive(Debug, Default, Deserialize)]
struct PageQuery {
    #[serde(default)]
    guild_id: Option<String>,
    #[serde(default)]
    icon_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct EnabledForm {
    enabled: bool,
}

#[derive(Debug, Deserialize)]
struct BlockForm {
    phrase: String,
    #[serde(default)]
    mode: String,
}

#[derive(Debug, Deserialize)]
struct GuildForm {
    guild_id: String,
    disabled: bool,
    #[serde(default)]
    reason: String,
}

#[derive(Debug, Deserialize)]
struct TakeBackForm {
    guild_id: String,
}

#[derive(Debug, Deserialize)]
struct AssignForm {
    guild_id: String,
    tag: String,
    badge: String,
    color: String,
    #[serde(default)]
    reason: String,
}

fn parse_color(value: &str) -> Option<u32> {
    let digits = value.trim().strip_prefix('#')?;
    (digits.len() == 6 && digits.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .then(|| u32::from_str_radix(digits, 16).ok())
        .flatten()
}

fn snowflake(value: &str) -> Option<&str> {
    let value = value.trim();
    (!value.is_empty() && value.len() <= 20 && value.bytes().all(|byte| byte.is_ascii_digit()))
        .then_some(value)
}

fn tag_phrase(value: &str) -> Option<String> {
    let value = value.trim();
    ((1..=4).contains(&value.len()) && value.bytes().all(|byte| byte.is_ascii_alphanumeric()))
        .then(|| value.to_ascii_uppercase())
}

async fn page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Query(query): Query<PageQuery>,
    request: Request,
) -> Response {
    let config = state.config();
    let csrf_token = csrf::get_csrf_token(&request);
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let settings: Option<GuildTagAdminState> = client
        .get(API_PATH, None)
        .await
        .inspect_err(|error| tracing::warn!(%error, "admin API request failed: guild tag settings"))
        .ok();
    let guild_id = query.guild_id.as_deref().and_then(snowflake);
    let guild: Option<GuildTagDetail> = match guild_id {
        Some(id) => client
            .get(&format!("{API_PATH}/guilds/{id}"), None)
            .await
            .inspect_err(|error| tracing::warn!(%error, "admin API request failed: guild tag"))
            .ok(),
        None => None,
    };
    let markup = guild_tags_page(
        config,
        &auth.0,
        settings.as_ref(),
        guild_id,
        guild.as_ref(),
        query.icon_id.as_deref().and_then(snowflake),
        &csrf_token,
    );
    Html(markup.into_string()).into_response()
}

fn finish(
    state: &AppState,
    guild_id: Option<&str>,
    result: Result<Value, ApiError>,
    success: &'static str,
) -> Response {
    let config = state.config();
    let flash = match result {
        Ok(_) => FlashData::success(success),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: guild tag action");
            FlashData::error(error.refusal_message("The change could not be saved"))
        }
    };
    let query = guild_id.map_or_else(String::new, |id| format!("?guild_id={id}"));
    let back = format!("{}{PAGE_PATH}{query}", config.base_path);
    flash::redirect_with_flash(&back, flash, config.secure_cookies())
}

fn invalid(state: &AppState, message: &'static str) -> Response {
    let config = state.config();
    let back = format!("{}{PAGE_PATH}", config.base_path);
    flash::redirect_with_flash(&back, FlashData::error(message), config.secure_cookies())
}

async fn set_enabled(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<EnabledForm>,
) -> Response {
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/enabled"),
            Some(&json!({"enabled": form.enabled})),
            None,
        )
        .await;
    finish(&state, None, result, "Server tag switch saved")
}

async fn add_blocked(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<BlockForm>,
) -> Response {
    let Some(phrase) = tag_phrase(&form.phrase) else {
        return invalid(&state, "Enter 1 to 4 characters, only A-Z and 0-9");
    };
    let mode = if form.mode == "contains" {
        "contains"
    } else {
        "exact"
    };
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/blocklist"),
            Some(&json!({"phrase": phrase, "mode": mode})),
            None,
        )
        .await;
    finish(&state, None, result, "Blocked tag saved")
}

async fn remove_blocked(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<BlockForm>,
) -> Response {
    let Some(phrase) = tag_phrase(&form.phrase) else {
        return invalid(&state, "Unknown blocked tag");
    };
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::DELETE,
            &format!("{API_PATH}/blocklist/{phrase}"),
            None::<&Value>,
            None,
        )
        .await;
    finish(&state, None, result, "Blocked tag removed")
}

async fn set_guild_disabled(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<GuildForm>,
) -> Response {
    let Some(guild_id) = snowflake(&form.guild_id) else {
        return invalid(&state, "Enter a valid guild ID");
    };
    let reason = form.reason.trim();
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/guilds/{guild_id}"),
            Some(&json!({
                "disabled": form.disabled,
                "reason": (!reason.is_empty()).then_some(reason),
            })),
            None,
        )
        .await;
    let success = if form.disabled {
        "Server tag disabled"
    } else {
        "Server tag restored"
    };
    finish(&state, Some(guild_id), result, success)
}

async fn assign_tag(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<AssignForm>,
) -> Response {
    let Some(guild_id) = snowflake(&form.guild_id) else {
        return invalid(&state, "Enter a valid guild ID");
    };
    let (Some(tag), Some(color)) = (
        tag_phrase(&form.tag).filter(|tag| tag.len() >= 2),
        parse_color(&form.color),
    ) else {
        return invalid(
            &state,
            "Enter a tag of 2 to 4 characters, only A-Z and 0-9, and a color",
        );
    };
    let reason = form.reason.trim();
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/guilds/{guild_id}/tag"),
            Some(&json!({
                "tag": tag,
                "badge": form.badge,
                "color": color,
                "reason": (!reason.is_empty()).then_some(reason),
            })),
            None,
        )
        .await;
    finish(&state, Some(guild_id), result, "Server tag given")
}

async fn take_back_tag(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<TakeBackForm>,
) -> Response {
    let Some(guild_id) = snowflake(&form.guild_id) else {
        return invalid(&state, "Enter a valid guild ID");
    };
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::DELETE,
            &format!("{API_PATH}/guilds/{guild_id}/tag"),
            None::<&Value>,
            None,
        )
        .await;
    finish(&state, Some(guild_id), result, "Reserved tag taken back")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_safe_values_reach_the_api_path() {
        assert_eq!(snowflake(" 123 "), Some("123"));
        assert_eq!(snowflake("12/../3"), None);
        assert_eq!(snowflake(""), None);
        assert_eq!(tag_phrase(" mod "), Some("MOD".to_owned()));
        assert_eq!(tag_phrase("a/b"), None);
        assert_eq!(tag_phrase("TOOLONG"), None);
        assert_eq!(tag_phrase(""), None);
        assert_eq!(parse_color("#5b7cfa"), Some(0x005b_7cfa));
        assert_eq!(parse_color("#+12345"), None);
        assert_eq!(parse_color("5b7cfa"), None);
    }
}
