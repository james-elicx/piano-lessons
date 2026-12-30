"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/controls";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { signIn, signUp } from "@/lib/account/client";

const WORDS = {
  in: { title: "Sign in", other: "Create an account" },
  up: { title: "Create an account", other: "I have an account" },
};

export function SignInDialog({
  open,
  reason,
  onClose,
}: {
  open: boolean;
  /** What the account is needed for, when it was not asked for. */
  reason?: string;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  const submit = async () => {
    setBusy(true);
    setFailure("");
    try {
      await (mode === "in" ? signIn : signUp)(email.trim(), password);
      // Everything on the page belongs to a guest, so start over.
      location.reload();
    } catch (error) {
      setFailure((error as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={WORDS[mode].title}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <p className="mb-4 text-soft">
          {reason ?? "Your progress, favourites and sheet music are then on all your devices."}
        </p>
        <div className="space-y-4">
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <TextField
            label="Password"
            type="password"
            autoComplete={mode === "in" ? "current-password" : "new-password"}
            minLength={mode === "up" ? 8 : undefined}
            maxLength={128}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        {mode === "up" && (
          <p className="mt-2 text-[13px] text-soft">
            At least 8 characters. Keep it somewhere safe: the app cannot send you a new one.
          </p>
        )}
        <p role="alert" className="mt-3 empty:hidden">
          {failure}
        </p>
        <DialogActions>
          <Button
            variant="quiet"
            onClick={() => {
              setMode(mode === "in" ? "up" : "in");
              setFailure("");
            }}
          >
            {WORDS[mode].other}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {mode === "in" ? "Sign in" : "Create account"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
