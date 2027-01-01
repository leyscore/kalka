// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components and variables, without a window.
//!
//! A component is a layer with `data-kalka-type="component"`. An instance holds real copies of its
//! layers, so whatever draws, exports or lists the document needs to know nothing of components. Each
//! copy names the layer it copies, one level at a time: the copy of an instance inside a component
//! copies that instance, not its component.
//!
//! [`watch`] is all an open document needs. From then on every step, whoever makes it, ends with the
//! instances brought along, and with what was changed in an instance noted as its own.
pub mod code;
mod control;
mod fields;
mod instance;
mod keeper;
pub mod library;
mod links;
mod overrides;
mod property;
mod slot;
pub mod styles;
mod tree;
pub mod tweaks;
mod variant;
pub mod variables;

pub use control::{CONTROL_KINDS, Control, Kind as ControlKind, LOOKS, Looks, Range as ControlRange, Role, Takes, Tie, build_control, control_owner, control_properties, control_shown, make_part, remove_control};
pub use fields::is_place;
pub use instance::{can_hold, can_show, detach, insert_instance, make_component, make_instance, push_to_component, reset, reset_kind, restore_component, swap};
pub use keeper::{watch, watch_with};
pub use links::Links;
pub use overrides::{CHANGE_KINDS, Override, change_kinds, has_changes, is_look, looks_changed, overrides, set_overrides};
pub use property::{Drives, PropertyKind, Property, add_property, can_expose, defined, drive, driven, driven_by, drop_property, expose, expose_instance, free_name, is_exposed, move_property, given_to, properties, rename_property, set_default, set_property, value_of};
pub use slot::{SlotRules, can_be_slot, clear_slot, fill_slot, is_filled, make_slot, refused_in, reset_slot, set_slot_rules, slot_of, slot_rules, slots_in};
pub use tree::{
    component_around, component_name, component_of, components, default_variant, fits, instance_of, instances, instances_around, is_borrowed, is_closed, is_component, is_instance, is_set, nested_instances, note, own_components, set_note, set_of, source_of, type_of, variants,
};
pub use variant::{Revalued, Set, combine, name_new_variant, start_set, variant_like, variant_values};

/// Does something as one step of undo, or as a part of the step that is open.
pub(crate) fn step<T>(d: &mut kalka_doc::Doc, label: &str, f: impl FnOnce(&mut kalka_doc::Doc) -> T) -> T {
    let own = !d.is_editing();
    if own {
        d.begin(label)
    }
    let out = f(d);
    if own {
        d.commit()
    }
    out
}
