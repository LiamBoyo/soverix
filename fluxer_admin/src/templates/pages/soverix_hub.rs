// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            badge::{BadgeVariant, badge},
            page_container::{page_header, page_header_with_back},
        },
        layout::admin_layout,
    },
};
use maud::{Markup, html};
use serde::Deserialize;

/// The sidebar item of the start page. The pages of the features use it too, so it stays marked there.
pub const SOVERIX_KEY: &str = "soverix";
const TITLE: &str = "Soverix Features";

pub struct Feature {
    pub title: &'static str,
    pub description: &'static str,
    pub path: &'static str,
    /// Answers with `enabled` or `mode`.
    pub api_path: &'static str,
    pub required_acls: &'static [&'static str],
}

pub const FEATURES: [Feature; 8] = [
    Feature {
        title: "What's New",
        description: "The window that tells users what changed: entries in English and Hungarian, drafts, schedule and cover images.",
        path: "/soverix-news",
        api_path: "/admin/soverix/news",
        required_acls: &[acl::INSTANCE_CONFIG_VIEW],
    },
    Feature {
        title: "Automation",
        description: "Welcome and goodbye messages, automatic roles, a word filter, a message protection and a case log that communities turn on in their settings.",
        path: "/soverix-automation",
        api_path: "/admin/soverix/automation",
        required_acls: &[acl::INSTANCE_CONFIG_VIEW],
    },
    Feature {
        title: "Onboarding",
        description: "What new members go through: introduction, rules they have to accept, role picker and channel tour.",
        path: "/soverix-onboarding",
        api_path: "/admin/soverix/onboarding",
        required_acls: &[acl::INSTANCE_CONFIG_VIEW],
    },
    Feature {
        title: "Applications",
        description: "Communities that take new members by application, with questions and reviewers. Also stops joining before a rollback.",
        path: "/soverix-applications",
        api_path: "/admin/soverix/applications",
        required_acls: &[acl::INSTANCE_CONFIG_VIEW],
    },
    Feature {
        title: "Server Home",
        description: "A home page for communities: header, notice, the most active members of the week, newcomers and links.",
        path: "/soverix-server-home",
        api_path: "/admin/soverix/server-home",
        required_acls: &[acl::INSTANCE_CONFIG_VIEW],
    },
    Feature {
        title: "Server Tags",
        description: "Short tags next to the names of members, with pixel icons and reserved tags.",
        path: "/soverix-guild-tags",
        api_path: "/admin/soverix/guild-tags",
        required_acls: &[acl::INSTANCE_CONFIG_VIEW, acl::GUILD_UPDATE_SETTINGS],
    },
    Feature {
        title: "Typing Indicators",
        description: "Custom typing indicators with emojis, an animation and a verb.",
        path: "/soverix-typing-styles",
        api_path: "/admin/soverix/typing-styles",
        required_acls: &[acl::INSTANCE_CONFIG_VIEW],
    },
    Feature {
        title: "Levels",
        description: "Global LevelUP: XP, levels, tuning and the leaderboard.",
        path: "/soverix-levels",
        api_path: "/admin/soverix/levels",
        required_acls: &[acl::INSTANCE_CONFIG_VIEW],
    },
];

#[derive(Debug, Deserialize)]
pub struct FeatureState {
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    mode: Option<String>,
}

impl FeatureState {
    fn badge(&self) -> Markup {
        match (self.mode.as_deref(), self.enabled) {
            (Some("on"), _) | (None, true) => badge("On", BadgeVariant::Success),
            (Some("shadow"), _) => badge("Shadow", BadgeVariant::Warning),
            _ => badge("Off", BadgeVariant::Default),
        }
    }
}

/// The header of a feature page, with the way back to the start page.
pub fn soverix_page_header(config: &AdminConfig, title: &str, description: &str) -> Markup {
    let back = format!("{}/soverix", config.base_path);
    page_header_with_back(title, Some(description), &back, Some(TITLE))
}

pub fn hub_page(
    config: &AdminConfig,
    auth: &AuthContext,
    states: &[Option<FeatureState>; FEATURES.len()],
) -> Markup {
    let content = html! {
        div class="space-y-6" {
            (page_header(TITLE, Some("Everything Soverix adds to this instance. Open a card to change its settings.")))
            div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" {
                @for (feature, state) in FEATURES.iter().zip(states) {
                    @if acl::has_any_permission(auth.acls(), feature.required_acls) {
                        (feature_card(config, feature, state.as_ref()))
                    }
                }
            }
        }
    };
    admin_layout(config, auth, TITLE, SOVERIX_KEY, None, content)
}

fn feature_card(config: &AdminConfig, feature: &Feature, state: Option<&FeatureState>) -> Markup {
    html! {
        a href={(config.base_path) (feature.path)} class="flex flex-col gap-2 rounded-lg border border-neutral-200 bg-white p-5 transition-colors hover:border-neutral-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2" {
            span class="flex items-center justify-between gap-3" {
                span class="font-semibold text-base text-neutral-900" { (feature.title) }
                @if let Some(state) = state { (state.badge()) }
            }
            span class="text-sm text-neutral-500" { (feature.description) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn badge_of(json: &str) -> String {
        serde_json::from_str::<FeatureState>(json)
            .unwrap()
            .badge()
            .into_string()
    }

    #[test]
    fn state_badge_reads_the_switch_and_the_mode() {
        assert!(badge_of(r#"{"enabled":true,"blocklist":[]}"#).contains("On"));
        assert!(badge_of(r#"{"enabled":false}"#).contains("Off"));
        assert!(badge_of(r#"{"mode":"on"}"#).contains("On"));
        assert!(badge_of(r#"{"mode":"shadow"}"#).contains("Shadow"));
        assert!(badge_of(r#"{"mode":"off"}"#).contains("Off"));
    }
}
