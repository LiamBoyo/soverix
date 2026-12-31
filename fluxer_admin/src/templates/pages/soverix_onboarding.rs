// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            error_display::error_alert,
            form::{csrf_input, danger_button, danger_button_for, submit_button},
            page_container::card_with_header,
        },
        layout::admin_layout,
        pages::soverix_hub::{SOVERIX_KEY, soverix_page_header},
    },
};
use maud::{Markup, html};
use serde::Deserialize;

const TITLE: &str = "Onboarding";
/// Drawn again after the switch, so the button offers the opposite state.
const PAGE_ID: &str = "soverix-onboarding";

#[derive(Debug, Deserialize)]
pub struct OnboardingAdminState {
    pub enabled: bool,
    #[serde(default)]
    pub images: Vec<OnboardingImage>,
}

#[derive(Debug, Deserialize)]
pub struct OnboardingImage {
    pub guild_id: String,
    pub guild_name: Option<String>,
    pub image_url: String,
    pub uploaded_at: String,
}

pub fn onboarding_page(
    config: &AdminConfig,
    auth: &AuthContext,
    settings: Option<&OnboardingAdminState>,
    csrf_token: &str,
) -> Markup {
    let can_edit = acl::has_permission(auth.acls(), acl::INSTANCE_CONFIG_UPDATE);
    let can_remove = acl::has_permission(auth.acls(), acl::GUILD_UPDATE_SETTINGS);
    let content = html! {
        div id=(PAGE_ID) class="space-y-6" {
            (soverix_page_header(config, TITLE, "What new members of a community see first: introduction, rules, role picker and channel tour"))
            @if let Some(settings) = settings {
                (switch_card(&config.base_path, settings.enabled, can_edit, csrf_token))
                (images_card(&config.base_path, &settings.images, can_remove, csrf_token))
                (about_card(config))
            } @else {
                (error_alert("Failed to load the onboarding settings"))
            }
        }
    };
    admin_layout(config, auth, TITLE, SOVERIX_KEY, None, content)
}

fn switch_card(base_path: &str, enabled: bool, can_edit: bool, csrf_token: &str) -> Markup {
    card_with_header(
        "Instance switch",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                @if enabled {
                    "The onboarding is on. Turning it off lets every new member write at once. What communities set up is kept."
                } @else {
                    "The onboarding is off. New members see the community right away, and nobody can set one up."
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "The API follows a change at once. Open clients can take up to five minutes."
            }
            @if can_edit {
                form method="post" action={(base_path) "/soverix-onboarding/enabled"}
                    data-admin-refresh-on-success={"#" (PAGE_ID)} {
                    (csrf_input(csrf_token))
                    input type="hidden" name="enabled" value=(!enabled);
                    @if enabled { (danger_button("Turn off")) } @else { (submit_button("Turn on")) }
                }
            }
        },
    )
}

fn images_card(
    base_path: &str,
    images: &[OnboardingImage],
    can_remove: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Pictures",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                "Pictures that communities uploaded for the introduction in their onboarding."
            }
            @if images.is_empty() {
                p class="text-sm text-neutral-500" { "No community has uploaded a picture." }
            } @else {
                ul class="grid gap-4 sm:grid-cols-2" {
                    @for image in images {
                        @let name = image.guild_name.as_deref().unwrap_or("Unknown community");
                        li class="space-y-2 rounded-lg border border-neutral-200 p-3" {
                            img src=(image.image_url) alt="" loading="lazy" class="w-full rounded object-cover" style="aspect-ratio: 4 / 1";
                            div class="flex items-center justify-between gap-3" {
                                div class="min-w-0" {
                                    a href={(base_path) "/guilds/" (image.guild_id)} class="block truncate text-sm text-brand-primary hover:underline" { (name) }
                                    p class="text-xs text-neutral-500" { (image.uploaded_at.get(..10).unwrap_or_default()) }
                                }
                                @if can_remove {
                                    form method="post" action={(base_path) "/soverix-onboarding/images/remove"}
                                        onsubmit="return confirm('Remove this picture? The file is deleted.')" {
                                        (csrf_input(csrf_token))
                                        input type="hidden" name="guild_id" value=(image.guild_id);
                                        (danger_button_for("Remove", name))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
    )
}

fn about_card(config: &AdminConfig) -> Markup {
    card_with_header(
        "How it works",
        html! {
            ul class="list-disc space-y-2 pl-5 text-sm text-neutral-500" {
                li { "Each community turns its own onboarding on in its settings. It is off until then." }
                li { "Only people who join while it is on go through it. Members from before are not affected." }
                li { "Members who still have to accept the rules cannot write, react or join voice channels. The API checks this, also for old clients." }
                li {
                    "The role picker shows self-assignable roles, and keeps to the verification level of the community. Automatic roles can wait for the rules, see "
                    a href={(config.base_path) "/soverix-automation"} class="text-brand-primary hover:underline" { "Automation" }
                    "."
                }
                li { "Phrase bans and blocked sites apply to every text, also to those saved earlier." }
            }
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_button_asks_for_the_opposite_state() {
        let render =
            |enabled, can_edit| switch_card("/admin", enabled, can_edit, "csrf").into_string();
        let off = render(false, true);
        assert!(off.contains(r#"name="enabled" value="true""#) && off.contains("Turn on"));
        assert!(off.contains(r#"action="/admin/soverix-onboarding/enabled""#));
        assert!(off.contains(r##"data-admin-refresh-on-success="#soverix-onboarding""##));
        let on = render(true, true);
        assert!(on.contains(r#"name="enabled" value="false""#) && on.contains("Turn off"));
        assert!(!render(true, false).contains("<form"));
    }

    #[test]
    fn staff_can_remove_the_pictures() {
        let images = [OnboardingImage {
            guild_id: "42".to_owned(),
            guild_name: Some("<Club>".to_owned()),
            image_url: "https://media.test/banners/7/0123abcd.webp?size=640".to_owned(),
            uploaded_at: "2026-12-29T09:00:00.000Z".to_owned(),
        }];
        let render = |can| images_card("/admin", &images, can, "csrf").into_string();
        let page = render(true);
        assert!(page.contains(r#"action="/admin/soverix-onboarding/images/remove""#));
        assert!(page.contains(r#"name="guild_id" value="42""#));
        assert!(page.contains("&lt;Club&gt;") && page.contains("banners/7/0123abcd.webp"));
        assert!(!render(false).contains("<form"));
        assert!(
            !images_card("/admin", &[], true, "csrf")
                .into_string()
                .contains("<form")
        );
    }
}
