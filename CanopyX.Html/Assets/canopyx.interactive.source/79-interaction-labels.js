  // ---------- the texts of checking, editing and actions, which CanopyX.labels lists on every interactive runtime ----------
  DEFAULT_LABELS = Object.freeze(Object.assign({}, DEFAULT_LABELS, {
    actions: "Actions", editValue: "Edit {column}", saveEdit: "Save", cancelEdit: "Cancel", invalidEdit: "Enter a valid {column} value.",
    interactionPending: "Waiting for the host…", interactionRejected: "The host declined the operation.",
    interactionFailed: "Operation failed: {error}", markMove: "Move this node", moveHere: "Move here",
    moveBefore: "Move before", moveAfter: "Move after", cancelMove: "Cancel move"
  }));
