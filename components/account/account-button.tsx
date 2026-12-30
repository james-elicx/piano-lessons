"use client";

import { Button, IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Menu } from "@/components/ui/popover";
import { useToast } from "@/components/ui/toast";
import { signOut } from "@/lib/account/client";
import type { Account } from "@/lib/account/types";

export function AccountButton({
  account,
  onSignIn,
}: {
  account: Account | null;
  onSignIn: () => void;
}) {
  const toast = useToast();
  if (!account)
    return (
      <Button
        aria-label="Sign in"
        aria-haspopup="dialog"
        onClick={onSignIn}
        className="max-sm:w-9 max-sm:px-0 max-sm:pointer-coarse:w-11"
      >
        <Icon name="person" size={18} className="sm:hidden" />
        <span className="max-sm:hidden">Sign in</span>
      </Button>
    );
  return (
    <Menu
      label="Account"
      trigger={(props) => <IconButton {...props} icon="person" label="Account" />}
      items={[
        { label: account.email, disabled: true, onSelect: () => {} },
        {
          label: "Sign out",
          onSelect: () =>
            void signOut().then(
              () => location.reload(),
              (error: Error) => toast({ message: error.message }),
            ),
        },
      ]}
    />
  );
}
