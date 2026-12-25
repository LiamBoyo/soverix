// SPDX-License-Identifier: AGPL-3.0-or-later

//! Soverix Global LevelUP: mode, tuning, statistics, anomalies and the XP of one user.

use crate::{
    acl,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            error_display::error_alert,
            form::{
                FORM_INPUT_CLASS, FORM_LABEL_CLASS, csrf_input, danger_button, secondary_button,
                submit_button,
            },
            page_container::card_with_header,
            table::{data_table, table_cell, table_row},
        },
        layout::admin_layout,
        pages::soverix_hub::{SOVERIX_KEY, soverix_page_header},
    },
};
use maud::{Markup, html};
use serde::Deserialize;
use serde_json::{Map, Value};

/// The tuning keys in the order the form shows them, with a label and a hint. Must match
/// `SOVERIX_LEVEL_TUNING_BOUNDS` in `SoverixLevelConstants.ts`; the API checks the bounds.
pub const TUNING_FIELDS: &[(&str, &str, &str)] = &[
    (
        "msg_xp_min",
        "Message XP, lowest",
        "A paid message earns a random amount between the lowest and the highest.",
    ),
    ("msg_xp_max", "Message XP, highest", ""),
    (
        "msg_cooldown_s",
        "Message cooldown (seconds)",
        "Over every community together.",
    ),
    ("msg_daily_cap", "Message XP per day", "UTC day."),
    ("voice_xp_per_min", "Voice XP per minute", ""),
    ("voice_daily_cap", "Voice XP per day", "UTC day."),
    (
        "min_account_age_days",
        "Account age (days)",
        "Younger accounts, and accounts without a verified email, earn nothing.",
    ),
    ("min_guild_age_days", "Community age (days)", ""),
    (
        "min_guild_humans",
        "Community members (not bots)",
        "Counted exactly, up to this number.",
    ),
    (
        "min_content_chars",
        "Message length (characters)",
        "Without emojis, mentions and links. A message passes with enough characters, enough words or an attachment.",
    ),
    ("min_content_words", "Message length (words)", ""),
    (
        "repeat_window",
        "Repeat check (last messages)",
        "A message equal to one of these earns nothing.",
    ),
    (
        "conversation_window_min",
        "Conversation window (minutes)",
        "Someone else must have written in the channel within this time.",
    ),
    (
        "curve_a",
        "Level curve: a",
        "XP from level L to L+1 = a·L² + b·L + c.",
    ),
    ("curve_b", "Level curve: b", ""),
    ("curve_c", "Level curve: c", ""),
];

#[derive(Debug, Deserialize)]
pub struct LevelAdminState {
    pub mode: String,
    pub tuning: Map<String, Value>,
    pub defaults: Map<String, Value>,
    pub store_available: bool,
    pub stats: Option<LevelStats>,
}

#[derive(Debug, Deserialize)]
pub struct LevelStats {
    pub users_with_xp: i64,
    pub level_histogram: Vec<LevelBucket>,
    pub active_24h: i64,
    pub xp_24h_p50: i64,
    pub xp_24h_p90: i64,
    pub xp_24h_p99: i64,
    pub msg_cap_hits_24h: i64,
    pub voice_cap_hits_24h: i64,
}

#[derive(Debug, Deserialize)]
pub struct LevelBucket {
    pub level: i64,
    pub users: i64,
}

#[derive(Debug, Deserialize)]
pub struct LevelSettings {
    pub show_on_profile: bool,
    pub show_on_leaderboard: bool,
    pub levelup_notify: bool,
}

#[derive(Debug, Deserialize)]
pub struct LevelDaily {
    pub day: String,
    pub msg_xp: i64,
    pub voice_xp: i64,
    pub msg_cap_hit: bool,
    pub voice_cap_hit: bool,
}

#[derive(Debug, Deserialize)]
pub struct LevelAdjustment {
    pub actor_id: String,
    pub kind: String,
    pub delta: i64,
    pub total_before: i64,
    pub total_after: i64,
    pub reason: String,
    pub at: String,
}

#[derive(Debug, Deserialize)]
pub struct LevelUser {
    pub user_id: String,
    pub total_xp: i64,
    pub level: i64,
    pub level_start_xp: i64,
    pub next_level_xp: i64,
    pub rank: Option<i64>,
    pub settings: LevelSettings,
    pub excluded: bool,
    pub excluded_reason: Option<String>,
    pub daily: Vec<LevelDaily>,
    pub adjustments: Vec<LevelAdjustment>,
}

#[derive(Debug, Deserialize)]
pub struct AnomalyGain {
    pub user_id: String,
    pub username: Option<String>,
    pub xp: i64,
}

#[derive(Debug, Deserialize)]
pub struct AnomalyCaps {
    pub user_id: String,
    pub username: Option<String>,
    pub days: i64,
}

#[derive(Debug, Deserialize)]
pub struct LevelAnomalies {
    pub top_xp_24h: Vec<AnomalyGain>,
    pub cap_days_7d: Vec<AnomalyCaps>,
    pub cap_days_30d: Vec<AnomalyCaps>,
}

pub struct LevelsPageData<'a> {
    pub state: Option<&'a LevelAdminState>,
    pub user_id: Option<&'a str>,
    pub user: Option<&'a LevelUser>,
    /// None: not asked for. Some(None): the request failed.
    pub anomalies: Option<Option<&'a LevelAnomalies>>,
}

pub fn levels_page(
    config: &AdminConfig,
    auth: &AuthContext,
    data: &LevelsPageData<'_>,
    csrf_token: &str,
) -> Markup {
    let acls = auth.acls();
    let can_edit = acl::has_permission(acls, acl::INSTANCE_CONFIG_UPDATE);
    let can_lookup = acl::has_permission(acls, acl::USER_LOOKUP);
    let can_adjust = acl::has_permission(acls, acl::USER_UPDATE_FLAGS);
    let content = html! {
        div class="space-y-6" {
            (soverix_page_header(config, "Levels", "Soverix LevelUP: one global XP total per user, earned in community channels and voice"))
            @match data.state {
                None => { (error_alert("Failed to load the LevelUP settings")) }
                Some(state) => {
                    (mode_card(config, state, can_edit, csrf_token))
                    @if let Some(stats) = &state.stats { (stats_card(stats)) }
                    (tuning_card(config, state, can_edit, csrf_token))
                    @if can_lookup { (user_card(config, data.user_id, data.user, can_adjust, csrf_token)) }
                    (anomalies_card(config, state.store_available, data.anomalies, can_edit, csrf_token))
                }
            }
        }
    };
    admin_layout(config, auth, "Levels", SOVERIX_KEY, None, content)
}

fn mode_card(
    config: &AdminConfig,
    state: &LevelAdminState,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    let modes: [(&str, &str, &str); 3] = [
        (
            "off",
            "Off",
            "Nothing is counted and nothing is shown. Stored XP stays.",
        ),
        (
            "shadow",
            "Shadow",
            "XP is counted silently: users see nothing, no endpoint answers. Use it to check the numbers before going live.",
        ),
        (
            "on",
            "On",
            "XP is counted and shown: profiles, leaderboard, /rank and level-up notices. Shadow XP is kept.",
        ),
    ];
    card_with_header(
        "Mode",
        html! {
            p class="mb-2 text-sm text-neutral-700" {
                "Current mode: " strong { (state.mode) }
            }
            @if !state.store_available {
                div class="mb-4" {
                    (error_alert("This instance has no Valkey/Redis store for LevelUP (standalone mode is needed), so it can only be off."))
                }
            }
            ul class="mb-4 space-y-1 text-sm text-neutral-500" {
                @for (_, label, hint) in &modes {
                    li { strong { (label) } ": " (hint) }
                }
            }
            p class="mb-4 text-sm text-neutral-500" {
                "A change can take up to half a minute to reach every API process, and up to five minutes to reach open clients."
            }
            @if can_edit {
                div class="flex flex-wrap gap-2" {
                    @for (value, label, _) in &modes {
                        @if *value != state.mode && (state.store_available || *value == "off") {
                            form method="post" action={(config.base_path) "/soverix-levels/mode"} {
                                (csrf_input(csrf_token))
                                input type="hidden" name="mode" value=(value);
                                @if *value == "off" {
                                    (danger_button(&format!("Switch to {label}")))
                                } @else {
                                    (submit_button(&format!("Switch to {label}")))
                                }
                            }
                        }
                    }
                }
            }
        },
    )
}

fn stats_card(stats: &LevelStats) -> Markup {
    card_with_header(
        "Statistics",
        html! {
            dl class="mb-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4" {
                (stat("Users with XP", stats.users_with_xp))
                (stat("Active in 24 h", stats.active_24h))
                (stat("XP in 24 h, median", stats.xp_24h_p50))
                (stat("XP in 24 h, p90", stats.xp_24h_p90))
                (stat("XP in 24 h, p99", stats.xp_24h_p99))
                (stat("Message cap reached today", stats.msg_cap_hits_24h))
                (stat("Voice cap reached today", stats.voice_cap_hits_24h))
            }
            @if !stats.level_histogram.is_empty() {
                (data_table(&["Levels", "Users"], html! {
                    @for bucket in &stats.level_histogram {
                        (table_row(html! {
                            (table_cell(false, html! { (bucket.level) "–" (bucket.level + 4) }))
                            (table_cell(true, html! { (bucket.users) }))
                        }))
                    }
                }))
            }
        },
    )
}

fn stat(label: &str, value: i64) -> Markup {
    html! {
        div {
            dt class="text-neutral-500" { (label) }
            dd class="font-semibold text-neutral-900" { (value) }
        }
    }
}

fn number_text(map: &Map<String, Value>, key: &str) -> String {
    map.get(key)
        .and_then(Value::as_i64)
        .map(|value| value.to_string())
        .unwrap_or_default()
}

fn tuning_card(
    config: &AdminConfig,
    state: &LevelAdminState,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Tuning",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                "Changes apply to new XP only. The default is shown under each field."
            }
            form method="post" action={(config.base_path) "/soverix-levels/tuning"} class="space-y-4" {
                (csrf_input(csrf_token))
                div class="grid grid-cols-1 gap-4 sm:grid-cols-2" {
                    @for (key, label, hint) in TUNING_FIELDS {
                        div class="flex flex-col gap-1" {
                            label for=(key) class=(FORM_LABEL_CLASS) { (label) }
                            input id=(key) type="number" name=(key) required step="1"
                                value=(number_text(&state.tuning, key)) disabled[!can_edit]
                                class=(FORM_INPUT_CLASS);
                            span class="text-neutral-500 text-xs" {
                                "Default: " (number_text(&state.defaults, key))
                                @if !hint.is_empty() { ". " (hint) }
                            }
                        }
                    }
                }
                @if can_edit { (submit_button("Save tuning")) }
            }
        },
    )
}

fn user_card(
    config: &AdminConfig,
    user_id: Option<&str>,
    user: Option<&LevelUser>,
    can_adjust: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "XP of a user",
        html! {
            form method="get" action={(config.base_path) "/soverix-levels"} class="mb-4 flex flex-wrap items-end gap-2" {
                div {
                    label for="user_id" class=(FORM_LABEL_CLASS) { "User ID" }
                    input id="user_id" type="text" name="user_id" inputmode="numeric" required
                        value=[user_id] class=(FORM_INPUT_CLASS);
                }
                (secondary_button("Look up"))
            }
            @if let Some(id) = user_id {
                @match user {
                    None => { (error_alert("Failed to load the XP of this user")) }
                    Some(user) => { (user_detail(config, id, user, can_adjust, csrf_token)) }
                }
            }
        },
    )
}

fn yes_no(value: bool) -> &'static str {
    if value { "yes" } else { "no" }
}

fn user_detail(
    config: &AdminConfig,
    id: &str,
    user: &LevelUser,
    can_adjust: bool,
    csrf_token: &str,
) -> Markup {
    let action = |path: &str| format!("{}/soverix-levels/users/{id}/{path}", config.base_path);
    html! {
        div class="space-y-4" {
            dl class="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4" {
                div { dt class="text-neutral-500" { "User" } dd class="font-semibold text-neutral-900" {
                    a class="underline" href={(config.base_path) "/users/" (user.user_id)} { (user.user_id) }
                } }
                (stat("Total XP", user.total_xp))
                (stat("Level", user.level))
                div { dt class="text-neutral-500" { "Rank" } dd class="font-semibold text-neutral-900" {
                    @match user.rank { Some(rank) => { "#" (rank) } None => { "not listed" } }
                } }
                div { dt class="text-neutral-500" { "Level progress" } dd class="text-neutral-900" {
                    (user.total_xp - user.level_start_xp) " / " (user.next_level_xp - user.level_start_xp)
                } }
                div { dt class="text-neutral-500" { "On profile / leaderboard" } dd class="text-neutral-900" {
                    (yes_no(user.settings.show_on_profile)) " / " (yes_no(user.settings.show_on_leaderboard))
                } }
                div { dt class="text-neutral-500" { "Level-up notice" } dd class="text-neutral-900" {
                    (yes_no(user.settings.levelup_notify))
                } }
                div { dt class="text-neutral-500" { "Excluded" } dd class="text-neutral-900" {
                    @if user.excluded {
                        "yes"
                        @if let Some(reason) = &user.excluded_reason { ": " (reason) }
                    } @else { "no" }
                } }
            }
            @if can_adjust {
                div class="grid grid-cols-1 gap-4 lg:grid-cols-2" {
                    form method="post" action=(action("adjust")) class="space-y-2 rounded-lg border border-neutral-200 p-4" {
                        (csrf_input(csrf_token))
                        p class="font-semibold text-neutral-900 text-sm" { "Adjust XP" }
                        div class="flex flex-col gap-1" {
                            label for="delta" class=(FORM_LABEL_CLASS) { "Change (may be negative)" }
                            input id="delta" type="number" name="delta" step="1" class=(FORM_INPUT_CLASS);
                        }
                        label class="flex items-center gap-2 text-sm text-neutral-700" {
                            input type="checkbox" name="reset" value="true";
                            "Reset to zero instead"
                        }
                        div class="flex flex-col gap-1" {
                            label for="adjust_reason" class=(FORM_LABEL_CLASS) { "Reason (logged)" }
                            input id="adjust_reason" type="text" name="reason" required maxlength="500" class=(FORM_INPUT_CLASS);
                        }
                        (submit_button("Save"))
                    }
                    form method="post" action=(action("exclusion")) class="space-y-2 rounded-lg border border-neutral-200 p-4" {
                        (csrf_input(csrf_token))
                        p class="font-semibold text-neutral-900 text-sm" {
                            @if user.excluded { "Take back into LevelUP" } @else { "Exclude from LevelUP" }
                        }
                        p class="text-neutral-500 text-sm" {
                            "An excluded user earns no XP and is not on the leaderboard. The XP is kept."
                        }
                        input type="hidden" name="excluded" value=(!user.excluded);
                        div class="flex flex-col gap-1" {
                            label for="exclusion_reason" class=(FORM_LABEL_CLASS) { "Reason (logged)" }
                            input id="exclusion_reason" type="text" name="reason" required maxlength="500" class=(FORM_INPUT_CLASS);
                        }
                        @if user.excluded { (submit_button("Include")) } @else { (danger_button("Exclude")) }
                    }
                }
            }
            @if !user.daily.is_empty() {
                p class="font-semibold text-neutral-900 text-sm" { "Daily XP (UTC, last 35 days)" }
                (data_table(&["Day", "Messages", "Voice", "Cap reached"], html! {
                    @for day in &user.daily {
                        (table_row(html! {
                            (table_cell(false, html! { (day.day) }))
                            (table_cell(false, html! { (day.msg_xp) }))
                            (table_cell(false, html! { (day.voice_xp) }))
                            (table_cell(true, html! {
                                @if day.msg_cap_hit { "messages " }
                                @if day.voice_cap_hit { "voice" }
                            }))
                        }))
                    }
                }))
            }
            @if !user.adjustments.is_empty() {
                p class="font-semibold text-neutral-900 text-sm" { "Staff changes" }
                (data_table(&["When (UTC)", "Staff", "Change", "Total", "Reason"], html! {
                    @for entry in &user.adjustments {
                        (table_row(html! {
                            (table_cell(true, html! { (entry.at) }))
                            (table_cell(true, html! {
                                a class="underline" href={(config.base_path) "/users/" (entry.actor_id)} { (entry.actor_id) }
                            }))
                            (table_cell(false, html! {
                                @match entry.kind.as_str() {
                                    "delta" => { @if entry.delta > 0 { "+" } (entry.delta) }
                                    other => { (other) }
                                }
                            }))
                            (table_cell(false, html! { (entry.total_before) " → " (entry.total_after) }))
                            (table_cell(true, html! { (entry.reason) }))
                        }))
                    }
                }))
            }
        }
    }
}

fn user_link(config: &AdminConfig, user_id: &str, username: Option<&str>) -> Markup {
    html! {
        a class="underline" href={(config.base_path) "/soverix-levels?user_id=" (user_id)} {
            (username.unwrap_or(user_id))
        }
    }
}

fn anomalies_card(
    config: &AdminConfig,
    store_available: bool,
    anomalies: Option<Option<&LevelAnomalies>>,
    can_edit: bool,
    csrf_token: &str,
) -> Markup {
    card_with_header(
        "Anomalies",
        html! {
            p class="mb-4 text-sm text-neutral-500" {
                "Top earners of the last 24 hours, and the users who reached a daily cap most often. A name opens the user above."
            }
            @if store_available {
                div class="mb-4 flex flex-wrap gap-2" {
                    form method="get" action={(config.base_path) "/soverix-levels"} {
                        input type="hidden" name="anomalies" value="1";
                        (secondary_button("Load the lists"))
                    }
                    @if can_edit {
                        form method="post" action={(config.base_path) "/soverix-levels/leaderboard/rebuild"} {
                            (csrf_input(csrf_token))
                            (secondary_button("Rebuild the leaderboard"))
                        }
                    }
                }
            } @else {
                p class="text-sm text-neutral-500" { "Needs the Valkey/Redis store." }
            }
            @match anomalies {
                None => {}
                Some(None) => { (error_alert("Failed to load the anomaly lists")) }
                Some(Some(lists)) => {
                    div class="grid grid-cols-1 gap-4 lg:grid-cols-3" {
                        div {
                            p class="mb-2 font-semibold text-neutral-900 text-sm" { "XP in the last 24 h" }
                            (data_table(&["User", "XP"], html! {
                                @for entry in &lists.top_xp_24h {
                                    (table_row(html! {
                                        (table_cell(false, user_link(config, &entry.user_id, entry.username.as_deref())))
                                        (table_cell(true, html! { (entry.xp) }))
                                    }))
                                }
                            }))
                        }
                        (caps_table(config, "Cap days in 7 days", &lists.cap_days_7d))
                        (caps_table(config, "Cap days in 30 days", &lists.cap_days_30d))
                    }
                }
            }
        },
    )
}

fn caps_table(config: &AdminConfig, title: &str, entries: &[AnomalyCaps]) -> Markup {
    html! {
        div {
            p class="mb-2 font-semibold text-neutral-900 text-sm" { (title) }
            (data_table(&["User", "Days"], html! {
                @for entry in entries {
                    (table_row(html! {
                        (table_cell(false, user_link(config, &entry.user_id, entry.username.as_deref())))
                        (table_cell(true, html! { (entry.days) }))
                    }))
                }
            }))
        }
    }
}
