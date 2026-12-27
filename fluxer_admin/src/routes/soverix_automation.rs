// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    api::client::AdminApiClient,
    middleware::{
        auth::AuthContext,
        csrf,
        flash::{self, FlashData},
    },
    state::AppState,
    templates::pages::soverix_automation::{AutomationAdminState, automation_page},
};
use axum::{
    Form, Router,
    extract::{Request, State},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};

const API_PATH: &str = "/admin/soverix/automation";
const PAGE_PATH: &str = "/soverix-automation";

pub fn router() -> Router<AppState> {
    Router::new()
        .route(PAGE_PATH, get(page))
        .route("/soverix-automation/enabled", post(set_enabled))
        .route("/soverix-automation/sender", post(set_sender))
        .route("/soverix-automation/word-filter", post(set_word_filter))
        .route("/soverix-automation/auto-role", post(set_auto_role))
        .route("/soverix-automation/protection", post(set_protection))
        .route("/soverix-automation/case-log", post(set_case_log))
}

#[derive(Debug, Deserialize)]
struct EnabledForm {
    enabled: bool,
}

#[derive(Debug, Deserialize)]
struct SenderForm {
    /// Empty: the system account of the instance.
    #[serde(default)]
    user_id: String,
}

async fn page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let csrf_token = csrf::get_csrf_token(&request);
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let settings: Option<AutomationAdminState> = client
        .get(API_PATH, None)
        .await
        .inspect_err(|error| tracing::warn!(%error, "admin API request failed: automation"))
        .ok();
    let markup = automation_page(config, &auth.0, settings.as_ref(), &csrf_token);
    Html(markup.into_string()).into_response()
}

async fn set_enabled(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<EnabledForm>,
) -> Response {
    save_switch(&state, &auth.0, "enabled", form.enabled).await
}

async fn set_word_filter(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<EnabledForm>,
) -> Response {
    save_switch(&state, &auth.0, "word-filter", form.enabled).await
}

async fn set_auto_role(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<EnabledForm>,
) -> Response {
    save_switch(&state, &auth.0, "auto-role", form.enabled).await
}

async fn set_protection(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<EnabledForm>,
) -> Response {
    save_switch(&state, &auth.0, "protection", form.enabled).await
}

async fn set_case_log(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<EnabledForm>,
) -> Response {
    save_switch(&state, &auth.0, "case-log", form.enabled).await
}

async fn set_sender(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<SenderForm>,
) -> Response {
    let user_id = Some(form.user_id.trim()).filter(|id| !id.is_empty());
    save(
        &state,
        &auth.0,
        "sender",
        &json!({"user_id": user_id}),
        "Sender account saved",
    )
    .await
}

async fn save_switch(state: &AppState, auth: &AuthContext, name: &str, enabled: bool) -> Response {
    let body = json!({"enabled": enabled});
    save(state, auth, name, &body, "Automation switch saved").await
}

async fn save(
    state: &AppState,
    auth: &AuthContext,
    name: &str,
    body: &Value,
    saved: &str,
) -> Response {
    let config = state.config();
    let client = AdminApiClient::new(state.http_client(), config, &auth.session);
    let result: Result<Value, _> = client
        .send(Method::PUT, &format!("{API_PATH}/{name}"), Some(body), None)
        .await;
    let flash = match result {
        Ok(_) => FlashData::success(saved),
        Err(error) => {
            tracing::warn!(%error, name, "admin API request failed: automation setting");
            FlashData::error(error.refusal_message("The change could not be saved"))
        }
    };
    let back = format!("{}{PAGE_PATH}", config.base_path);
    flash::redirect_with_flash(&back, flash, config.secure_cookies())
}
