// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    api::client::AdminApiClient,
    middleware::{
        auth::AuthContext,
        csrf,
        flash::{self, FlashData},
    },
    state::AppState,
    templates::pages::soverix_server_home::{ServerHomeAdminState, server_home_page},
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

const API_PATH: &str = "/admin/soverix/server-home";
const PAGE_PATH: &str = "/soverix-server-home";

pub fn router() -> Router<AppState> {
    Router::new()
        .route(PAGE_PATH, get(page))
        .route("/soverix-server-home/enabled", post(set_enabled))
}

#[derive(Debug, Deserialize)]
struct EnabledForm {
    enabled: bool,
}

async fn page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let csrf_token = csrf::get_csrf_token(&request);
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let settings: Option<ServerHomeAdminState> = client
        .get(API_PATH, None)
        .await
        .inspect_err(|error| tracing::warn!(%error, "admin API request failed: server home"))
        .ok();
    let markup = server_home_page(config, &auth.0, settings.as_ref(), &csrf_token);
    Html(markup.into_string()).into_response()
}

async fn set_enabled(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<EnabledForm>,
) -> Response {
    let config = state.config();
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let result: Result<Value, _> = client
        .send(
            Method::PUT,
            &format!("{API_PATH}/enabled"),
            Some(&json!({"enabled": form.enabled})),
            None,
        )
        .await;
    let flash = match result {
        Ok(_) => FlashData::success("Server home switch saved"),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: server home switch");
            FlashData::error(error.refusal_message("The change could not be saved"))
        }
    };
    let back = format!("{}{PAGE_PATH}", config.base_path);
    flash::redirect_with_flash(&back, flash, config.secure_cookies())
}
