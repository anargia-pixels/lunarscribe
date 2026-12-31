import { RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { InlineConfirm } from "@lunarscribe/components/inline-confirm/inline-confirm";
import { reportFileError } from "@lunarscribe/components/lib/file-feedback";
import {
  SettingsBlock,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
} from "@lunarscribe/components/settings-dialog/settings-pane";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@lunarscribe/components/ui/alert";
import { Button } from "@lunarscribe/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lunarscribe/components/ui/select";
import { Spinner } from "@lunarscribe/components/ui/spinner";
import { toast } from "@lunarscribe/components/ui/toast";
import { redactEmail } from "@lunarscribe/utils/redact-email";
import { useState } from "react";

import { SYNC_PROVIDERS } from "@/lib/sync";
import type { SyncProvider, SyncStatus } from "@/lib/sync";
import { useSyncStore } from "@/stores/sync-store";

/** Connecting, or signing in again, signs in first and then syncs. */
type ConnectStage = "signing-in" | "syncing";

function getConnectionLabel(status: SyncStatus) {
  if (!status.provider) {
    return "Sync is off";
  }

  return `Connected to ${SYNC_PROVIDERS[status.provider]}`;
}

/** Tell the user what the slow first connection is waiting on. */
function getConnectMessage(stage: ConnectStage, provider: SyncProvider) {
  if (stage === "syncing") {
    return {
      title: "Syncing your files…",
      description:
        "Right after connecting, this can take a few seconds. You can keep writing while it finishes.",
    };
  }

  if (provider === "github") {
    return {
      title: "Setting up GitHub…",
      description:
        "Checking your GitHub sign-in and getting your backup ready. This can take a few seconds.",
    };
  }

  return {
    title: `Waiting for you to sign in to ${SYNC_PROVIDERS[provider]}…`,
    description:
      "Finish signing in on the page that opened in your browser, then come back here.",
  };
}

/** When the last sync ran, and the error that stopped the last one. */
function SyncStatusLine({ status }: { status: SyncStatus }) {
  if (!status.account && !status.lastSyncedAt && !status.error) {
    return null;
  }

  return (
    <span aria-live="polite" className="flex flex-col gap-0.5">
      {status.account && <span>{redactEmail(status.account)}</span>}
      {status.lastSyncedAt && (
        <span>Last sync: {new Date(status.lastSyncedAt).toLocaleString()}</span>
      )}
      {status.error && (
        <span className="text-destructive select-text">{status.error}</span>
      )}
    </span>
  );
}

export function SyncingPane() {
  const status = useSyncStore();

  const [selection, setSelected] = useState<SyncProvider>(
    status.provider ?? "github",
  );

  const selected = status.provider ?? selection;

  const [connectStage, setConnectStage] = useState<ConnectStage | null>(null);
  const [isPending, setPending] = useState(false);
  const [isDisconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);

  const isDisabled = status.isBusy || isPending;

  const connectMessage =
    connectStage && getConnectMessage(connectStage, selected);

  async function connect() {
    setConnectStage("signing-in");
    setPending(true);

    try {
      useSyncStore.setState(await window.lunarscribe.connectSync(selected));
      setConnectStage("syncing");
      await window.lunarscribe.syncFiles(null);
    } catch (cause) {
      if (!useSyncStore.getState().error) {
        reportFileError(
          cause,
          "Unable to connect sync",
          "Try connecting again after the current sync finishes.",
        );
      }
    } finally {
      setConnectStage(null);
      setPending(false);
    }
  }

  async function sync() {
    setPending(true);

    try {
      const result = await window.lunarscribe.syncFiles(null);

      if (!result.conflicts.length) {
        toast.add({
          type: "success",
          title: "Sync complete",
          description: `${result.pushed} sent, ${result.pulled} received.`,
        });
      }
    } catch (cause) {
      if (!useSyncStore.getState().error) {
        reportFileError(
          cause,
          "Unable to sync",
          "Try again after the current sync finishes.",
        );
      }
    } finally {
      setPending(false);
    }
  }

  async function disconnect() {
    setPending(true);

    try {
      useSyncStore.setState(await window.lunarscribe.disconnectSync());
    } catch (cause) {
      if (!useSyncStore.getState().error) {
        reportFileError(
          cause,
          "Unable to disconnect sync",
          "Try again after the current sync finishes.",
        );
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsPane>
      <SettingsGroup
        title="Sync"
        description="Back up your saved notes and drawings and keep them the same on all your devices. Lunarscribe syncs every five minutes while it is open."
      >
        <SettingsRow
          title="Provider"
          htmlFor="sync-provider"
          description={
            selected === "github"
              ? "Lunarscribe saves your files in a private repository called lunarscribe-bak-files and creates it if needed. Disconnecting keeps your files."
              : `You will sign in to ${SYNC_PROVIDERS[selected]} in your browser. Lunarscribe saves your files in a folder called lunarscribe-bak-files. Your sign-in stays on this computer.`
          }
        >
          <Select<SyncProvider>
            items={SYNC_PROVIDERS}
            value={selected}
            disabled={isDisabled || status.provider !== null}
            onValueChange={(value) => {
              if (value) {
                setSelected(value);
              }
            }}
          >
            <SelectTrigger id="sync-provider" className="w-56 justify-between">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectItem value="github">{SYNC_PROVIDERS.github}</SelectItem>
              <SelectItem value="google-drive">
                {SYNC_PROVIDERS["google-drive"]}
              </SelectItem>
              <SelectItem value="dropbox">{SYNC_PROVIDERS.dropbox}</SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
        {selected === "github" && status.provider === null && (
          <SettingsBlock>
            <div className="flex flex-col gap-2 text-sm">
              <p className="font-medium">Before you connect</p>
              <ol className="text-muted-foreground flex list-decimal flex-col gap-1 pl-5">
                <li>Install Git 2.38 or newer.</li>
                <li>
                  Install the GitHub CLI,{" "}
                  <code className="bg-muted font-code rounded px-1">gh</code>.
                </li>
                <li>
                  Sign in with{" "}
                  <code className="bg-muted font-code rounded px-1">
                    gh auth login
                  </code>{" "}
                  in a terminal.
                </li>
              </ol>
            </div>
          </SettingsBlock>
        )}
        <SettingsRow
          title={<span aria-live="polite">{getConnectionLabel(status)}</span>}
          description={
            isDisconnectConfirmOpen ? (
              "Google removes Lunarscribe's access on every device signed in to this Google account. Each one has to sign in again. Your files stay on your devices and in Google Drive."
            ) : (
              <SyncStatusLine status={status} />
            )
          }
        >
          {isDisconnectConfirmOpen ? (
            <InlineConfirm
              confirmLabel="Disconnect everywhere"
              onCancel={() => setDisconnectConfirmOpen(false)}
              onConfirm={() => {
                setDisconnectConfirmOpen(false);
                void disconnect();
              }}
            />
          ) : status.provider ? (
            <>
              {status.isSignInRequired && (
                <Button
                  disabled={isDisabled}
                  onClick={() => {
                    void connect();
                  }}
                >
                  Sign in again
                </Button>
              )}
              <Button
                variant="outline"
                disabled={isDisabled}
                onClick={() => {
                  // Google revokes access on every device, so ask first.
                  if (status.provider === "google-drive") {
                    setDisconnectConfirmOpen(true);
                  } else {
                    void disconnect();
                  }
                }}
              >
                Disconnect
              </Button>
              <Button
                disabled={isDisabled}
                onClick={() => {
                  void sync();
                }}
              >
                <HugeiconsIcon icon={RefreshIcon} strokeWidth={2} />
                {status.isBusy && !connectStage ? "Syncing…" : "Sync now"}
              </Button>
            </>
          ) : (
            <>
              {connectStage === "signing-in" && selected !== "github" && (
                <Button
                  variant="outline"
                  onClick={() => window.lunarscribe.cancelSyncSignIn()}
                >
                  Cancel sign-in
                </Button>
              )}
              <Button
                disabled={isDisabled}
                onClick={() => {
                  void connect();
                }}
              >
                {connectStage
                  ? "Connecting…"
                  : `Connect ${SYNC_PROVIDERS[selected]}`}
              </Button>
            </>
          )}
        </SettingsRow>
        {connectMessage && (
          <SettingsBlock>
            <Alert>
              <Spinner aria-hidden="true" />
              <AlertTitle>{connectMessage.title}</AlertTitle>
              <AlertDescription>{connectMessage.description}</AlertDescription>
            </Alert>
          </SettingsBlock>
        )}
      </SettingsGroup>
      <SettingsGroup title="How syncing works">
        <SettingsBlock>
          <p className="text-muted-foreground text-sm text-pretty">
            Press{" "}
            {window.lunarscribe.platform === "darwin" ? "Cmd+S" : "Ctrl+S"} to
            save the open file and sync it right away. Files opened from outside
            Lunarscribe are not synced.
          </p>
          <p className="text-muted-foreground text-sm text-pretty">
            {selected === "github"
              ? "If a note changed on two devices, Lunarscribe combines the changes when it can. When it can't, it keeps both copies and lets you know."
              : "If a note changed on two devices, Lunarscribe keeps both copies and lets you know. On the first sync, the most recently edited copy is kept."}
          </p>
          {selected === "google-drive" && (
            <p className="text-muted-foreground text-sm text-pretty">
              Google Drive renews your sign-in automatically. Disconnecting
              signs out every device that uses this Google account.
            </p>
          )}
        </SettingsBlock>
      </SettingsGroup>
    </SettingsPane>
  );
}
