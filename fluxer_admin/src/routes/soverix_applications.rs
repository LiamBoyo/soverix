// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    api::client::AdminApiClient,
    middleware::{
        auth::AuthContext,
        csrf,
        flash::{self, FlashData},
    },
    state::AppState,
    templates::pages::soverix_applications::{ApplicationsAdminState, applications_page},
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

const API_PATH: &str = "/admin/soverix/applications";
const PAGE_PATH: &str = "/soverix-applications";

pub fn router() -> Router<AppState> {
    Router::new()
        .route(PAGE_PATH, get(page))
        .route("/soverix-applications/enabled", post(set_enabled))
        .route("/soverix-applications/stopped", post(set_stopped))
}

#[derive(Debug, Deserialize)]
struct EnabledForm {
    enabled: bool,
}

#[derive(Debug, Deserialize)]
struct StoppedForm {
    stopped: bool,
}

async fn page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let csrf_token = csrf::get_csrf_token(&request);
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let settings: Option<ApplicationsAdminState> = client
        .get(API_PATH, None)
        .await
        .inspect_err(|error| tracing::warn!(%error, "admin API request failed: applications"))
        .ok();
    let markup = applications_page(config, &auth.0, settings.as_ref(), &csrf_token);
    Html(markup.into_string()).into_response()
}

async fn set_enabled(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<EnabledForm>,
) -> Response {
    let body = json!({"enabled": form.enabled});
    change(
        &state,
        &auth.0,
        "enabled",
        &body,
        "Applications switch saved",
    )
    .await
}

async fn set_stopped(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<StoppedForm>,
) -> Response {
    let done = if form.stopped {
        "Joining is stopped in every community that takes applications"
    } else {
        "The communities that were stopped here can take members again"
    };
    let body = json!({"stopped": form.stopped});
    change(&state, &auth.0, "stopped", &body, done).await
}

async fn change(
    state: &AppState,
    auth: &AuthContext,
    setting: &str,
    body: &Value,
    done: &str,
) -> Response {
    let config = state.config();
    let client = AdminApiClient::new(state.http_client(), config, &auth.session);
    let result: Result<Value, _> = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/{setting}"),
            Some(body),
            None,
        )
        .await;
    let flash = match result {
        Ok(_) => FlashData::success(done),
        Err(error) => {
            tracing::warn!(%error, setting, "admin API request failed: applications");
            FlashData::error(error.refusal_message("The change could not be saved"))
        }
    };
    let back = format!("{}{PAGE_PATH}", config.base_path);
    flash::redirect_with_flash(&back, flash, config.secure_cookies())
}
