// SPDX-License-Identifier: AGPL-3.0-or-later

//! Soverix Global LevelUP admin page. Every call goes through the admin API, which checks the ACLs and writes the
//! audit log.

use crate::{
    api::client::{AdminApiClient, ApiError},
    middleware::{
        auth::AuthContext,
        csrf,
        flash::{self, FlashData},
    },
    state::AppState,
    templates::pages::soverix_levels::{
        LevelAdminState, LevelAnomalies, LevelUser, LevelsPageData, TUNING_FIELDS, levels_page,
    },
};
use axum::{
    Form, Router,
    extract::{Path, Query, Request, State},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use reqwest::Method;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;

const API_PATH: &str = "/admin/soverix/levels";
const PAGE_PATH: &str = "/soverix-levels";
const MODES: [&str; 3] = ["off", "shadow", "on"];

pub fn router() -> Router<AppState> {
    Router::new()
        .route(PAGE_PATH, get(page))
        .route("/soverix-levels/mode", post(set_mode))
        .route("/soverix-levels/tuning", post(set_tuning))
        .route("/soverix-levels/leaderboard/rebuild", post(rebuild))
        .route("/soverix-levels/users/{user_id}/adjust", post(adjust))
        .route(
            "/soverix-levels/users/{user_id}/exclusion",
            post(set_exclusion),
        )
}

#[derive(Debug, Deserialize)]
struct PageQuery {
    #[serde(default)]
    user_id: Option<String>,
    #[serde(default)]
    anomalies: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModeForm {
    mode: String,
}

#[derive(Debug, Deserialize)]
struct AdjustForm {
    #[serde(default)]
    delta: String,
    #[serde(default)]
    reset: Option<String>,
    reason: String,
}

#[derive(Debug, Deserialize)]
struct ExclusionForm {
    excluded: bool,
    reason: String,
}

fn snowflake(value: &str) -> Option<&str> {
    let value = value.trim();
    (!value.is_empty() && value.len() <= 20 && value.bytes().all(|byte| byte.is_ascii_digit()))
        .then_some(value)
}

/// 1 to 500 characters after trimming, like the API.
fn reason(value: &str) -> Option<&str> {
    let value = value.trim();
    (!value.is_empty() && value.chars().count() <= 500).then_some(value)
}

/// The adjust request: a non-zero change, or a reset. Never both.
fn adjust_body(form: &AdjustForm) -> Result<Value, &'static str> {
    let reason = reason(&form.reason).ok_or("Give a reason (at most 500 characters)")?;
    let reset = form.reset.as_deref() == Some("true");
    let delta = form.delta.trim();
    match (reset, delta.is_empty()) {
        (true, true) => Ok(json!({"reset": true, "reason": reason})),
        (true, false) => Err("Give either a change or a reset, not both"),
        (false, true) => Err("Give a change, or tick the reset"),
        (false, false) => match delta.parse::<i64>() {
            Ok(value) if value != 0 && value.abs() <= 10_000_000 => {
                Ok(json!({"delta": value, "reason": reason}))
            }
            _ => Err("The change must be a whole number between -10000000 and 10000000, not 0"),
        },
    }
}

/// Every tuning key as a whole number; the API checks the bounds.
fn tuning_body(form: &HashMap<String, String>) -> Result<Value, &'static str> {
    let mut body = Map::new();
    for (key, _, _) in TUNING_FIELDS {
        let value = form
            .get(*key)
            .and_then(|text| text.trim().parse::<i64>().ok())
            .ok_or("Every tuning field needs a whole number")?;
        body.insert((*key).to_string(), json!(value));
    }
    Ok(Value::Object(body))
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
    let admin_state: Option<LevelAdminState> = client
        .get(API_PATH, None)
        .await
        .inspect_err(|error| tracing::warn!(%error, "admin API request failed: levels"))
        .ok();
    let user_id = query.user_id.as_deref().and_then(snowflake);
    let user: Option<LevelUser> = match user_id {
        Some(id) => client
            .get(&format!("{API_PATH}/users/{id}"), None)
            .await
            .inspect_err(
                |error| tracing::warn!(%error, "admin API request failed: level of a user"),
            )
            .ok(),
        None => None,
    };
    let anomalies: Option<Option<LevelAnomalies>> = if query.anomalies.as_deref() == Some("1") {
        Some(
            client
                .get(&format!("{API_PATH}/anomalies"), None)
                .await
                .inspect_err(
                    |error| tracing::warn!(%error, "admin API request failed: level anomalies"),
                )
                .ok(),
        )
    } else {
        None
    };
    let data = LevelsPageData {
        state: admin_state.as_ref(),
        user_id,
        user: user.as_ref(),
        anomalies: anomalies.as_ref().map(Option::as_ref),
    };
    let markup = levels_page(config, &auth.0, &data, &csrf_token);
    Html(markup.into_string()).into_response()
}

fn finish(
    state: &AppState,
    user_id: Option<&str>,
    result: Result<Value, ApiError>,
    success: &'static str,
) -> Response {
    let config = state.config();
    let flash = match result {
        Ok(_) => FlashData::success(success),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: levels action");
            FlashData::error(error.refusal_message("The change could not be saved"))
        }
    };
    let query = user_id.map_or_else(String::new, |id| format!("?user_id={id}"));
    let back = format!("{}{PAGE_PATH}{query}", config.base_path);
    flash::redirect_with_flash(&back, flash, config.secure_cookies())
}

fn invalid(state: &AppState, user_id: Option<&str>, message: &'static str) -> Response {
    let config = state.config();
    let query = user_id.map_or_else(String::new, |id| format!("?user_id={id}"));
    let back = format!("{}{PAGE_PATH}{query}", config.base_path);
    flash::redirect_with_flash(&back, FlashData::error(message), config.secure_cookies())
}

async fn set_mode(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<ModeForm>,
) -> Response {
    if !MODES.contains(&form.mode.as_str()) {
        return invalid(&state, None, "Unknown mode");
    }
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/mode"),
            Some(&json!({"mode": form.mode})),
            None,
        )
        .await;
    finish(&state, None, result, "LevelUP mode saved")
}

async fn set_tuning(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<HashMap<String, String>>,
) -> Response {
    let body = match tuning_body(&form) {
        Ok(body) => body,
        Err(message) => return invalid(&state, None, message),
    };
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/tuning"),
            Some(&body),
            None,
        )
        .await;
    finish(&state, None, result, "LevelUP tuning saved")
}

async fn rebuild(State(state): State<AppState>, auth: axum::Extension<AuthContext>) -> Response {
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send::<Value, Value>(
            Method::POST,
            &format!("{API_PATH}/leaderboard/rebuild"),
            None,
            None,
        )
        .await;
    finish(&state, None, result, "Leaderboard rebuilt")
}

async fn adjust(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(user_id): Path<String>,
    Form(form): Form<AdjustForm>,
) -> Response {
    let Some(id) = snowflake(&user_id) else {
        return invalid(&state, None, "Invalid user ID");
    };
    let body = match adjust_body(&form) {
        Ok(body) => body,
        Err(message) => return invalid(&state, Some(id), message),
    };
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::POST,
            &format!("{API_PATH}/users/{id}/adjust"),
            Some(&body),
            None,
        )
        .await;
    finish(&state, Some(id), result, "XP changed")
}

async fn set_exclusion(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(user_id): Path<String>,
    Form(form): Form<ExclusionForm>,
) -> Response {
    let Some(id) = snowflake(&user_id) else {
        return invalid(&state, None, "Invalid user ID");
    };
    let Some(reason) = reason(&form.reason) else {
        return invalid(&state, Some(id), "Give a reason (at most 500 characters)");
    };
    let client = AdminApiClient::new(state.http_client(), state.config(), &auth.0.session);
    let result = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/users/{id}/exclusion"),
            Some(&json!({"excluded": form.excluded, "reason": reason})),
            None,
        )
        .await;
    let success = if form.excluded {
        "User excluded from LevelUP"
    } else {
        "User taken back into LevelUP"
    };
    finish(&state, Some(id), result, success)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn form(delta: &str, reset: Option<&str>, reason: &str) -> AdjustForm {
        AdjustForm {
            delta: delta.to_string(),
            reset: reset.map(str::to_string),
            reason: reason.to_string(),
        }
    }

    #[test]
    fn adjust_takes_a_change_or_a_reset() {
        assert_eq!(
            adjust_body(&form("-25", None, " spam ")).unwrap(),
            json!({"delta": -25, "reason": "spam"})
        );
        assert_eq!(
            adjust_body(&form("", Some("true"), "farming")).unwrap(),
            json!({"reset": true, "reason": "farming"})
        );
        assert!(adjust_body(&form("5", Some("true"), "x")).is_err());
        assert!(adjust_body(&form("", None, "x")).is_err());
        assert!(adjust_body(&form("0", None, "x")).is_err());
        assert!(adjust_body(&form("1.5", None, "x")).is_err());
        assert!(adjust_body(&form("20000000", None, "x")).is_err());
        assert!(adjust_body(&form("5", None, "   ")).is_err());
    }

    #[test]
    fn tuning_needs_every_key_as_a_number() {
        let mut fields: HashMap<String, String> = TUNING_FIELDS
            .iter()
            .map(|(key, _, _)| ((*key).to_string(), "7".to_string()))
            .collect();
        fields.insert("_csrf".to_string(), "token".to_string());
        let body = tuning_body(&fields).unwrap();
        assert_eq!(body.as_object().unwrap().len(), TUNING_FIELDS.len());
        assert_eq!(body["msg_cooldown_s"], json!(7));
        fields.insert("curve_a".to_string(), "x".to_string());
        assert!(tuning_body(&fields).is_err());
        fields.remove("curve_a");
        assert!(tuning_body(&fields).is_err());
    }

    #[test]
    fn tuning_fields_match_the_api_keys() {
        let constants =
            include_str!("../../../fluxer_common/js/fluxer-constants/src/SoverixLevelConstants.ts");
        let bounds = constants
            .split("SOVERIX_LEVEL_TUNING_BOUNDS")
            .nth(1)
            .and_then(|rest| rest.split("});").next())
            .expect("the bounds object");
        let api_keys: Vec<&str> = bounds
            .lines()
            .filter_map(|line| line.trim().split_once(": [").map(|(key, _)| key))
            .collect();
        let form_keys: Vec<&str> = TUNING_FIELDS.iter().map(|(key, _, _)| *key).collect();
        assert_eq!(form_keys, api_keys);
    }
}
