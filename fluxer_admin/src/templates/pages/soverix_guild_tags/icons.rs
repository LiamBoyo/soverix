// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    config::AdminConfig,
    templates::components::{
        error_display::error_alert,
        form::{
            FORM_INPUT_CLASS, FORM_LABEL_CLASS, FORM_SELECT_CLASS, csrf_input, danger_button_for,
            secondary_button_for, submit_button,
        },
        page_container::card_with_header,
    },
};
use maud::{Markup, html};
use serde::Deserialize;

pub const ICON_MAX_BYTES: usize = 128 * 1024;
pub const ICONS_PER_UPLOAD: usize = 50;
pub const ICON_NAME_MAX_CHARS: usize = 48;

const PIXEL_STYLE: &str = "image-rendering: pixelated";
const DETAILS_SUMMARY_CLASS: &str = "cursor-pointer text-sm text-blue-600";

#[derive(Debug, Deserialize)]
pub struct IconVariant {
    pub id: String,
    pub badge: String,
    pub name: String,
    pub image_url: String,
}

#[derive(Debug, Deserialize)]
pub struct Icon {
    pub id: String,
    pub name: String,
    pub variants: Vec<IconVariant>,
}

#[derive(Debug, Deserialize)]
pub struct IconCategory {
    pub id: String,
    pub name: String,
    pub icons: Vec<Icon>,
}

pub struct IconPage<'a> {
    pub config: &'a AdminConfig,
    pub categories: &'a [IconCategory],
    pub can_edit: bool,
    pub csrf_token: &'a str,
}

/// Every badge value with the name staff gave it, such as `Iron Sword - Red`.
fn variant_label(icon: &Icon, variant: &IconVariant) -> String {
    if icon.variants.len() == 1 {
        icon.name.clone()
    } else {
        format!("{} - {}", icon.name, variant.name)
    }
}

pub fn badge_label(categories: &[IconCategory], badge: &str) -> String {
    categories
        .iter()
        .flat_map(|category| &category.icons)
        .find_map(|icon| {
            let variant = icon
                .variants
                .iter()
                .find(|variant| variant.badge == badge)?;
            Some(variant_label(icon, variant))
        })
        .unwrap_or_else(|| badge.to_owned())
}

pub fn badge_options(categories: &[IconCategory], selected: Option<&str>) -> Markup {
    html! {
        @for category in categories.iter().filter(|category| !category.icons.is_empty()) {
            optgroup label={"Pixel art: " (category.name)} {
                @for icon in &category.icons {
                    @for variant in &icon.variants {
                        option value=(variant.badge) selected[selected == Some(variant.badge.as_str())] {
                            (variant_label(icon, variant))
                        }
                    }
                }
            }
        }
    }
}

fn pixel_image(url: &str, class: &str) -> Markup {
    html! { img src=(url) alt="" loading="lazy" class={"object-contain " (class)} style=(PIXEL_STYLE); }
}

impl IconPage<'_> {
    fn form(&self, action: &str, hidden: &[(&str, &str)], class: &str, content: Markup) -> Markup {
        html! {
            form method="post" action={(self.config.base_path) "/soverix-guild-tags" (action)} class=(class) {
                (csrf_input(self.csrf_token))
                @for (name, value) in hidden {
                    input type="hidden" name=(name) value=(value);
                }
                (content)
            }
        }
    }

    /// The token goes in the query, because the CSRF check does not read multipart bodies.
    fn upload_form(&self, action: &str, id: &str, content: Markup, button: &str) -> Markup {
        html! {
            form method="post" enctype="multipart/form-data" class="flex flex-wrap items-end gap-2"
                action={(self.config.base_path) "/soverix-guild-tags" (action) "?_csrf=" (self.csrf_token)} {
                (content)
                div {
                    label for=(id) class=(FORM_LABEL_CLASS) { "PNG images" }
                    input id=(id) type="file" name="images" accept="image/png" multiple required
                        class="block text-sm"
                        onchange=(format!("this.setCustomValidity(this.files.length > {ICONS_PER_UPLOAD} ? 'Upload at most {ICONS_PER_UPLOAD} images at once' : '')"));
                }
                (submit_button(button))
            }
        }
    }

    fn name_input(&self, id: &str, value: &str) -> Markup {
        html! {
            div {
                label for=(id) class=(FORM_LABEL_CLASS) { "Name" }
                input id=(id) type="text" name="name" value=(value) required
                    maxlength=(ICON_NAME_MAX_CHARS) class=(FORM_INPUT_CLASS);
            }
        }
    }

    fn category_select(&self, id: &str, name: &str, selected: Option<&str>) -> Markup {
        html! {
            div {
                label for=(id) class=(FORM_LABEL_CLASS) { "Category" }
                select id=(id) name=(name) class=(FORM_SELECT_CLASS) {
                    @for category in self.categories {
                        option value=(category.id) selected[selected == Some(category.id.as_str())] { (category.name) }
                    }
                }
            }
        }
    }

    pub fn library_card(&self) -> Markup {
        card_with_header(
            "Pixel icons",
            html! {
                p class="mb-4 text-sm text-neutral-500" {
                    "Guilds can choose these next to the built-in badges. Point at an icon to see its name"
                    @if self.can_edit { ", or click it to rename it, move it or add color variants" }
                    "."
                }
                @if self.can_edit {
                    div class="mb-6 space-y-4" {
                        (self.form("/icon-categories", &[], "flex flex-wrap items-end gap-2", html! {
                            div {
                                label for="new_category" class=(FORM_LABEL_CLASS) { "New category" }
                                input id="new_category" type="text" name="name" required placeholder="Gaming"
                                    maxlength=(ICON_NAME_MAX_CHARS) class=(FORM_INPUT_CLASS);
                            }
                            (submit_button("Create category"))
                        }))
                        @if !self.categories.is_empty() {
                            (self.upload_form(
                                "/icons",
                                "new_icons",
                                self.category_select("new_icons_category", "target_id", None),
                                "Upload icons",
                            ))
                            p class="text-xs text-neutral-500" {
                                "Up to 50 images at once, each up to 128 KB and 512 by 512 pixels. The file name becomes the icon name: iron_sword.png is added as Iron Sword."
                            }
                        }
                    }
                }
                @if self.categories.is_empty() {
                    p class="text-sm text-neutral-500" { "There are no categories yet." }
                }
                div class="space-y-6" {
                    @for (index, category) in self.categories.iter().enumerate() {
                        (self.category(category, index))
                    }
                }
            },
        )
    }

    fn category(&self, category: &IconCategory, index: usize) -> Markup {
        let id = [("category_id", category.id.as_str())];
        let moving = |direction| [("category_id", category.id.as_str()), ("move", direction)];
        html! {
            section class="space-y-3" {
                h3 class="text-sm font-semibold text-neutral-900" {
                    (category.name) " (" (category.icons.len()) ")"
                }
                @if category.icons.is_empty() {
                    p class="text-sm text-neutral-500" { "No icons yet." }
                }
                div class="flex flex-wrap gap-2" {
                    @for icon in &category.icons { (self.tile(icon)) }
                }
                @if self.can_edit {
                    details {
                        summary class=(DETAILS_SUMMARY_CLASS) {
                            "Edit category" span class="sr-only" { ", " (category.name) }
                        }
                        div class="mt-2 flex flex-wrap items-end gap-2" {
                            (self.form("/icon-categories/update", &id, "flex flex-wrap items-end gap-2", html! {
                                (self.name_input(&format!("category_{}", category.id), &category.name))
                                (submit_button("Rename"))
                            }))
                            @if index > 0 {
                                (self.form("/icon-categories/update", &moving("up"), "", secondary_button_for("Move up", &category.name)))
                            }
                            @if index + 1 < self.categories.len() {
                                (self.form("/icon-categories/update", &moving("down"), "", secondary_button_for("Move down", &category.name)))
                            }
                            @if category.icons.is_empty() {
                                (self.form("/icon-categories/delete", &id, "", danger_button_for("Delete", &category.name)))
                            }
                        }
                    }
                }
            }
        }
    }

    fn tile(&self, icon: &Icon) -> Markup {
        const TILE_CLASS: &str = "relative inline-flex h-14 w-14 items-center justify-center rounded-lg border border-neutral-200";
        let content = html! {
            @if let Some(variant) = icon.variants.first() { (pixel_image(&variant.image_url, "h-8 w-8")) }
            @if icon.variants.len() > 1 {
                span class="absolute right-1 bottom-0 text-xs text-neutral-500" aria-hidden="true" { (icon.variants.len()) }
            }
        };
        html! {
            @if self.can_edit {
                a href={(self.config.base_path) "/soverix-guild-tags?icon_id=" (icon.id)} title=(icon.name)
                    aria-label={"Edit " (icon.name)} class={(TILE_CLASS) " hover:border-neutral-400"} { (content) }
            } @else {
                span title=(icon.name) role="img" aria-label=(icon.name) class=(TILE_CLASS) { (content) }
            }
        }
    }

    pub fn editor_card(&self, icon_id: &str) -> Markup {
        let found = self.categories.iter().find_map(|category| {
            let icon = category.icons.iter().find(|icon| icon.id == icon_id)?;
            Some((category, icon))
        });
        let Some((category, icon)) = found else {
            return error_alert("This icon no longer exists");
        };
        card_with_header(
            &format!("Edit icon: {}", icon.name),
            html! {
                div class="space-y-6" {
                    (self.form("/icons/update", &[("icon_id", &icon.id)], "flex flex-wrap items-end gap-2", html! {
                        (self.name_input("icon_name", &icon.name))
                        (self.category_select("icon_category", "category_id", Some(&category.id)))
                        (submit_button("Save"))
                    }))
                    div class="space-y-3" {
                        h3 class="text-sm font-semibold text-neutral-900" { "Color variants" }
                        @for (index, variant) in icon.variants.iter().enumerate() {
                            (self.variant_row(icon, variant, index == 0))
                        }
                    }
                    div class="space-y-2" {
                        (self.upload_form(
                            "/icons/variants",
                            "new_variants",
                            html! { input type="hidden" name="target_id" value=(icon.id); },
                            "Add color variants",
                        ))
                        p class="text-xs text-neutral-500" {
                            "Upload the same icon in other colors. The file name becomes the name of the color: red.png is added as Red."
                        }
                    }
                    div class="flex flex-wrap items-center gap-4" {
                        a href={(self.config.base_path) "/soverix-guild-tags"} class="text-sm text-blue-600 underline" { "Back to all icons" }
                        form method="post" action={(self.config.base_path) "/soverix-guild-tags/icons/delete"}
                            onsubmit="return confirm('Delete this icon with all its colors? Guilds that use it switch to the star.')" {
                            (csrf_input(self.csrf_token))
                            input type="hidden" name="icon_id" value=(icon.id);
                            (danger_button_for("Delete icon", &icon.name))
                        }
                    }
                }
            },
        )
    }

    fn variant_row(&self, icon: &Icon, variant: &IconVariant, is_default: bool) -> Markup {
        let ids = [
            ("icon_id", icon.id.as_str()),
            ("variant_id", variant.id.as_str()),
        ];
        let make_default = [ids[0], ids[1], ("make_default", "true")];
        html! {
            div class="flex flex-wrap items-end gap-2" {
                (pixel_image(&variant.image_url, "h-10 w-10"))
                (self.form("/icons/variants/update", &ids, "flex flex-wrap items-end gap-2", html! {
                    (self.name_input(&format!("variant_{}", variant.id), &variant.name))
                    (submit_button("Rename"))
                }))
                @if is_default {
                    span class="py-2 text-sm text-neutral-500" { "Shown first" }
                } @else {
                    (self.form("/icons/variants/update", &make_default, "", secondary_button_for("Show first", &variant.name)))
                }
                @if icon.variants.len() > 1 {
                    form method="post" action={(self.config.base_path) "/soverix-guild-tags/icons/variants/delete"}
                        onsubmit="return confirm('Delete this color? Guilds that use it switch to the first color.')" {
                        (csrf_input(self.csrf_token))
                        @for (name, value) in ids { input type="hidden" name=(name) value=(value); }
                        (danger_button_for("Delete", &variant.name))
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library() -> Vec<IconCategory> {
        let variant = |id: &str, name: &str| IconVariant {
            id: id.to_owned(),
            badge: format!("px:{id}:0123abcd"),
            name: name.to_owned(),
            image_url: format!("https://media.test/custom-badges/{id}/0123abcd.png"),
        };
        vec![IconCategory {
            id: "1".to_owned(),
            name: "Gaming".to_owned(),
            icons: vec![
                Icon {
                    id: "2".to_owned(),
                    name: "Iron Sword".to_owned(),
                    variants: vec![variant("3", "Default"), variant("4", "Red")],
                },
                Icon {
                    id: "5".to_owned(),
                    name: "<Shield>".to_owned(),
                    variants: vec![variant("6", "Default")],
                },
            ],
        }]
    }

    #[test]
    fn badges_show_by_the_name_staff_gave_them() {
        let categories = library();
        assert_eq!(
            badge_label(&categories, "px:4:0123abcd"),
            "Iron Sword - Red"
        );
        assert_eq!(badge_label(&categories, "px:6:0123abcd"), "<Shield>");
        assert_eq!(badge_label(&categories, "star"), "star");
        let options = badge_options(&categories, Some("px:4:0123abcd")).into_string();
        assert!(
            options.contains(r#"<option value="px:4:0123abcd" selected>Iron Sword - Red</option>"#)
        );
        assert!(options.contains("&lt;Shield&gt;"));
    }
}
