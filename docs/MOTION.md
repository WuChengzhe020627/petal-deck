# PetalDeck motion

Motion should make it clear what changed and where to continue working. An unchanged title, line of text, selection or caret is an anchor. Keep it in place and at full opacity.

## Choose an existing pattern

| Interaction | What moves | Reference |
| --- | --- | --- |
| Switch Edit and Done | Leave the reading layout in place. Fade overlay controls in and out over 160 ms. Reserve their width in both modes. | `EditTools`, `useEditSurface`, `TileList` |
| Rename a label | Keep the name and editor on the same baseline. Reveal a 1 px underline from the left in 200 ms. Retract it toward the left on save, cancel and Escape. | `.petal-name-line` in `src/index.css`, `InlineRename` |
| Show a field or ask for confirmation | Keep the selected name mounted. Expand only the space beneath it over 190–230 ms and fade in the new controls. Reverse on cancel. | `EditTools`, `ContentHeight`, `ConfirmRemoval` |
| Remove an item in a card | Place the confirmation beside its trigger, including for keyboard removal. Focus Cancel. On Escape, return focus to the origin without scrolling. Disable actions as soon as dismissal starts or the selection changes. Animate the last item out before settling into the empty state. | `useRemoval`, `TablePopover`, `EntryList`, `MediaCard`, `FlowchartCard` |
| Add an item | Let the item rise 9 px from below over 280 ms, with a shorter fade. Keep existing siblings keyed and let them move aside. Focus the first field and reveal it in its own scroller. | `AnimatedEntry`, `InsertHere`, `focusEntry` in `EntryList.tsx` |
| Add or remove a diagram step | Introduce the inner step from 6 px below over 220 ms. Fade a removed step and its connections together over 170 ms. Leave the outer transform to React Flow. | `FlowchartCard.css` |
| Reorder items | The held row tracks the pointer directly. Neighbors yield over 190 ms. On release or keyboard movement, settle from the painted positions over 220 ms. | `EntryGrip`, `nudgeEntry` |
| Change a choice or filter a list | Fade a changed value for 170 ms. Keep unchanged rows. Move a surviving result by at most one visible row over 210 ms. Limit arrivals from outside the list to 5 px. | `.petal-fade-in`, `FilterOption`, `revealOption` |
| Type in workspace search | Move the field edge and reserve space for the counter and actions together over 230 ms. Keep variable-height results within 5 px of their destination. Echo typing immediately and coalesce scans for 100 ms. Navigation keys commit the draft immediately. | `WorkspaceSearch`, `.petal-search-tools` |
| Open or dismiss the Lumen model menu | Rotate the chevron through 180 degrees over 200 ms. Reverse from its current angle on dismissal. | `LumenPanel` |
| Change a matrix | Column types keep the same widths. After a structural edit, measure visible cells before and after the change. Translate surviving cells for 245 ms. Removed text fades for 130 ms. | `TablePopover`, `useMatrixMotion` |
| Review a workspace plan | Keep the dialog and navigation mounted. Slide the step and page selections, ease completed progress over 280 ms and use the canvas page transition for a new preview. Disable interaction with the exiting page immediately. | `WorkspacePlanView`, `workspacePlan.css` |
| Choose an existing folder | Expand and collapse inside the plan editor with the chevron anchored to the right. Keep the drawer visible in its own pane. Filter by stable folder ID with short travel. Fade the selected label, retain the leaf on long paths and return focus on selection or Escape. | `PlanLocation`, `SettingsDrawer`, `FilterOption` |
| Create a subfolder in a plan | Expand the indented path field under a selected parent. Match the picker timing in both directions, keep the parent anchored and reserve room for the focus ring. Keep the field mounted while changing parents. Make the exiting row inert immediately. | `SubfolderField`, `SettingsDrawer`, `workspacePlan.css` |
| Move the selected segment | Slide one white pill or highlight between targets with `selectionSpring`. If the entire group moves, carry the selection with it. | `src/lib/motion.ts`, `LumenPanel`, `TableOptions` |
| Open a menu | Attach to the trigger with a small offset and scale. Keep column actions inside the card where space permits. Release focus and pointer targets as the 110 ms exit starts. Reopen before exit completes and confirm both clicking and keyboard work. | `popoverMotion`, `PetalPopover` |
| Review page moves | Keep surviving rows keyed. Ease filtered results by at most 5 px over 210 ms. Expand and contract the destination editor and tree rows in place. Reuse page transitions between the folder overview and a single page. Release pointer and keyboard targets as soon as exit begins. | `OrganizationPicker`, `OrganizationTree`, `PlanSheet`, `SettingsDrawer` |
| Preview semantic groups | Expand card captions and group coverage independently. Animate the checkmark both ways. Ease the height between waiting and results. Fade group labels in from 3 px below over 150 ms. Remove outdated hints from the accessible label and disable submission immediately during a new comparison. | `OrganizationPicker`, `PlanTick`, `SettingsDrawer`, `ContentHeight` |
| Open or close a folder | Rotate the disclosure mark over 200 ms. Expand or collapse affected rows, keeping surviving rows keyed. Ease changes of indentation over 230 ms. Keep the reveal target visible while rows settle. Stop following immediately on user interaction. | `PageTree`, `SidebarRow`, `pageTree.css` |
| Edit a Note table | Let displaced cells settle over 200 ms. Keep input and column dragging synchronous. For a large grid fade the table once. | `noteTable.ts`, `NoteTableTools` |
| Adjust a node or photograph | Follow the pointer without tweening during a drag. Keep diagram connections attached. Ease a reset and anchor image zoom to the pointer. | `FlowchartSize`, `useImageZoom` |
| Switch a page or Space | Fade the previous page over 105 ms. Introduce the destination from 11 px below over 320 ms, slowing into place. | `MainCanvas` |
| Change a panel or the canvas | Synchronize rails and grid over 260 ms. Fit the Lumen width to the live space beside the sidebar. Clip the panel during its own reveal so the text stays still. Track a resize directly, settling to the grid over 130 ms. Fade a removed card for 180 ms before contracting the grid over 290 ms. | `railTransition`, `BentoGrid` |
| Enter or leave macOS fullscreen | Ease the sidebar toggle into the available space on entry. On exit, restore clearance inside the native animation. WebKit can suspend frames until the lights are already back. Keep Edit and Done centered through their fade. | `Topbar`, `macos.rs` |
| Drag at a canvas edge | Follow the card's bottom when it fits. Keep the grip visible on taller cards. After release, ease away spare height over 130–430 ms according to distance. A new grip freezes the current height. | `gridScroll` in `BentoGrid` |

Use the constants in [motion.ts](../src/lib/motion.ts) for the shared springs and surface easing. Keep timing in one place for each pattern. Add a pattern here when a new interaction has different constraints.

## Implementation rules

For modal keyboard navigation, use `cycleDialogFocus` in `restoreFocus.ts`. WebKit can skip buttons when macOS Keyboard Navigation is off. Keep the entire Tab sequence inside the foremost modal and make essential inline action buttons explicit tab stops. During list animation, a stationary pointer must preserve the keyboard highlight.

1. **Preserve identity.** Key items by their persistent IDs. Keep an option's temporary row identity through a rename. A changed model must leave an unchanged Lumen setup hint mounted.
2. **Protect the text.** Match reading and editing fonts, width, line height, wrapping, padding and scrollbar gutter. Avoid scaling text to mimic resizing. For multiline input, let the caret follow the browser immediately. Move only displaced content below the caret. Respect IME composition.
3. **Move the right boundary.** Measure natural content at the final width. Animate the container height when surrounding content must move. For reordering, translate from the last painted position. Keep the moving preview separate from the persisted order.
4. **Allow interruption.** Check fast reversals, Escape, pointer cancellation, window blur and focus changes. Make departing UI inert immediately and exclude it from search and the active accessibility tree. Return focus to the trigger after inline actions.
5. **Respect scrolling.** Reveal controls in their own viewport. Check a low confirmation before any automation tool scrolls to click it. Release measurements, pointer capture, observers, animation frames and listeners on cleanup.
6. **Respect reduced motion.** Cover CSS, Motion and Web Animations. Preserve the final size, focus, selection and write behavior when durations are zero. An animation completing must never authorize a mutation. Keep drafts and editors mounted as the OS preference changes. Test normal → reduced → normal in the same window with `useReducedMotion` and `MotionRoot`.
7. **Keep rendering cheap.** Group geometry reads, then write transforms. Limit measurement to the affected visible elements. Schedule layout-affecting observer work outside resize delivery. Investigate browser errors at their source.
8. **Keep streamed text anchored.** Reuse the assistant row through persistence. Preserve completed paragraphs, table column widths, selections and scroll positions. Reveal complete math and table rows in place. Avoid an entrance animation for each token or a second animation when saving. Honor manual scrollback. Fade a transcript only on entering a chat. Keep the viewport pinned to the bottom only when the reader was already there.

Use the [verification checklist](QA.md) for both the happy path and interrupted interactions.
