// SPDX-License-Identifier: AGPL-3.0-or-later

//! The start page of every Soverix feature. A new feature gets a row in `FEATURES`, not a sidebar item.

use crate::{
    acl,
    api::client::AdminApiClient,
    middleware::auth::AuthContext,
    state::AppState,
    templates::pages::soverix_hub::{FEATURES, FeatureState, hub_page},
};
use axum::{
    Router,
    extract::State,
    response::{Html, IntoResponse, Response},
    routing::get,
};

pub fn router() -> Router<AppState> {
    Router::new().route("/soverix", get(page))
}

async fn page(State(state): State<AppState>, auth: axum::Extension<AuthContext>) -> Response {
    let config = state.config();
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let can_view = acl::has_permission(auth.0.acls(), acl::INSTANCE_CONFIG_VIEW);
    let load = async |index: usize| -> Option<FeatureState> {
        if !can_view {
            return None;
        }
        let path = FEATURES[index].api_path;
        client
            .get(path, None)
            .await
            .inspect_err(
                |error| tracing::warn!(%error, path, "admin API request failed: feature state"),
            )
            .ok()
    };
    let states: [Option<FeatureState>; FEATURES.len()] = tokio::join!(
        load(0),
        load(1),
        load(2),
        load(3),
        load(4),
        load(5),
        load(6),
        load(7)
    )
    .into();
    Html(hub_page(config, &auth.0, &states).into_string()).into_response()
}
