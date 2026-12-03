# Secretary menu simplification

Secretary now uses Menu, Preview, and Settings. Its default workspace is a vertical customer-menu outline. Main Menu, Submenu, and Sub-submenu identify the hierarchy, with numbered levels beyond that. Expansion indentation stops at 30px, and return links are excluded from the outline to prevent circular duplication. Other saved menus remain accessible through a collapsed selector.

Editing opens the reply first. Submenus and links stay with that reply; message matching, priority, and activation live under Advanced. New submenus automatically receive Back and Main Menu controls and link into their containing menu on save. Retrying a failed containing-menu update does not create a second submenu. Unsaved reply navigation asks before discarding changes.

Set up PRIME menu creates the requested 27-menu structure, including Inquiry (Price List, Operations, Other Services), Connect With Us, and Ordering. Fixed scoped IDs let setup resume after a failed request. Existing starter replies and unrelated flows are preserved. Setup does not change the welcome menu, enable Secretary, or send messages. Leaf replies intentionally remain empty for the operator's real details. Saving Settings while enabling a selected welcome menu checks all reachable replies and targets and identifies unfinished entries.

Preview can navigate saved submenu buttons locally. Photo upload, fallback replies, per-chat pause/resume, scheduling, and the existing Telegram callback engine remain available. This release changes the shared admin frontend, not the server automation engine.

Validation: production typecheck; Secretary rendered UI regression covering reply edits, case preservation, automatic return controls, cancelled draft navigation, interrupted setup/retry, preserved starter edits, all 27 menus, and incomplete-menu activation checks; an 81-level cyclic-menu fixture checks bounded indentation and no circular outline expansion. The standard Mini App release gate also runs the existing regression inventory and production build. Physical Android rendering is not claimed by these DOM checks.
