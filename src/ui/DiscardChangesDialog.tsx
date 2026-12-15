"use client";

import { useRef } from "react";

import { Button } from "./Button";
import { Dialog } from "./Dialog";

/**
 * Accessible confirmation shown before an action would discard unsaved Artifact
 * editor text. Focus starts on "Keep editing" and returns to the trigger when
 * closed; cancelling leaves the editor and its text untouched.
 */
export function DiscardChangesDialog({
  artifactTitle,
  actionDescription,
  onCancel,
  onConfirm,
}: {
  artifactTitle: string;
  actionDescription: string;
  onCancel(): void;
  onConfirm(): void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog
      open
      onClose={onCancel}
      titleId="discard-changes-dialog-title"
      describedById="discard-changes-dialog-description"
      initialFocusRef={cancelRef}
      className="sm:max-w-md"
    >
      <div className="border-b border-rule px-5 py-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
          Unsaved changes
        </p>
        <h2
          id="discard-changes-dialog-title"
          className="mt-1 font-serif text-xl font-semibold text-ink"
        >
          Discard unsaved changes?
        </h2>
      </div>

      <div className="px-5 py-4">
        <p
          id="discard-changes-dialog-description"
          className="text-sm leading-relaxed text-ink-muted"
        >
          You have unsaved changes to the Artifact{" "}
          <strong className="font-medium text-ink">{artifactTitle}</strong>. Discard them before{" "}
          {actionDescription}? This does not create a Revision.
        </p>
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-rule px-5 py-4 sm:flex-row sm:items-center sm:justify-end">
        <Button
          ref={cancelRef}
          variant="ghost"
          onClick={onCancel}
          className="self-start sm:self-auto"
        >
          Keep editing
        </Button>
        <Button variant="primary" onClick={onConfirm} className="w-full sm:w-auto">
          Discard changes
        </Button>
      </div>
    </Dialog>
  );
}
