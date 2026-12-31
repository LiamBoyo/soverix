// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    api::client::AdminApiClient,
    middleware::{
        auth::AuthContext,
        csrf,
        flash::{self, FlashData},
    },
    state::AppState,
    templates::pages::soverix_onboarding::{OnboardingAdminState, onboarding_page},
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

const API_PATH: &str = "/admin/soverix/onboarding";
const PAGE_PATH: &str = "/soverix-onboarding";

pub fn router() -> Router<AppState> {
    Router::new()
        .route(PAGE_PATH, get(page))
        .route("/soverix-onboarding/enabled", post(set_enabled))
        .route("/soverix-onboarding/images/remove", post(remove_image))
}

#[derive(Debug, Deserialize)]
struct EnabledForm {
    enabled: bool,
}

#[derive(Debug, Deserialize)]
struct ImageForm {
    guild_id: u64,
}

async fn page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let csrf_token = csrf::get_csrf_token(&request);
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let settings: Option<OnboardingAdminState> = client
        .get(API_PATH, None)
        .await
        .inspect_err(|error| tracing::warn!(%error, "admin API request failed: onboarding"))
        .ok();
    let markup = onboarding_page(config, &auth.0, settings.as_ref(), &csrf_token);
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
        Ok(_) => FlashData::success("Onboarding switch saved"),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: onboarding switch");
            FlashData::error(error.refusal_message("The change could not be saved"))
        }
    };
    let back = format!("{}{PAGE_PATH}", config.base_path);
    flash::redirect_with_flash(&back, flash, config.secure_cookies())
}

async fn remove_image(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Form(form): Form<ImageForm>,
) -> Response {
    let config = state.config();
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let result: Result<Value, _> = client
        .send(
            Method::DELETE,
            &format!("{API_PATH}/images/{}", form.guild_id),
            None::<&Value>,
            None,
        )
        .await;
    let flash = match result {
        Ok(_) => FlashData::success("Picture removed"),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: onboarding image");
            FlashData::error(error.refusal_message("The picture could not be removed"))
        }
    };
    let back = format!("{}{PAGE_PATH}", config.base_path);
    flash::redirect_with_flash(&back, flash, config.secure_cookies())
}
