import {
  ArrowUpRight01Icon,
  Copy01Icon,
  Download01Icon,
  RefreshIcon,
  RotateRight01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  SettingsBlock,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
} from "@lunarscribe/components/settings-dialog/settings-pane";
import { Button } from "@lunarscribe/components/ui/button";
import { Spinner } from "@lunarscribe/components/ui/spinner";
import { toast } from "@lunarscribe/components/ui/toast";
import { useEffect, useState } from "react";

import type { AppInfo } from "@/lib/updates";
import type { UpdateStatus } from "@/stores/update-store";
import { useUpdateStore } from "@/stores/update-store";

/** Rows of the technical info list, in display order. */
const INFO_ROWS = [
  { key: "version", label: "Version" },
  { key: "electron", label: "Electron" },
  { key: "chromium", label: "Chromium" },
  { key: "node", label: "Node.js" },
  { key: "v8", label: "V8" },
  { key: "operatingSystem", label: "Operating system" },
  { key: "architecture", label: "Architecture" },
  { key: "applicationFolder", label: "Application folder" },
  { key: "userDataFolder", label: "User data folder" },
] as const satisfies readonly { key: keyof AppInfo; label: string }[];

/** Where users report problems; opens in the browser. */
const REPORT_URL = "https://github.com/anargia-pixels/lunarscribe/issues/new";

/** The system details as `Label: value` lines, for pasting into a report. */
function formatInfo(info: AppInfo) {
  return INFO_ROWS.map((row) => `${row.label}: ${info[row.key]}`).join("\n");
}

function getUpdateMessage(
  status: UpdateStatus,
  version: string | null,
  error: string | null,
) {
  switch (status) {
    case "idle":
      return "Lunarscribe checks GitHub for a newer release at startup.";
    case "checking":
      return "Checking for updates…";
    case "current":
      return "Lunarscribe is up to date.";
    case "failed":
      return error ?? "Unable to check for updates.";
    case "available":
      return `Lunarscribe ${version} is available.`;
    case "downloading":
      return `Downloading Lunarscribe ${version}…`;
    case "ready":
      return `Lunarscribe ${version} is installed. Save your buffers, then restart to use it.`;
  }
}

/** About pane: checking for and installing updates, then version and system details. */
export function AboutPane() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const status = useUpdateStore((state) => state.status);
  const version = useUpdateStore((state) => state.version);
  const error = useUpdateStore((state) => state.error);
  const check = useUpdateStore((state) => state.check);
  const install = useUpdateStore((state) => state.install);
  const isBusy = status === "checking" || status === "downloading";

  useEffect(() => {
    let isCancelled = false;

    void window.lunarscribe.getAppInfo().then((next) => {
      if (!isCancelled) {
        setInfo(next);
      }
    });

    return () => {
      isCancelled = true;
    };
  }, []);

  return (
    <SettingsPane>
      <SettingsGroup title="Updates">
        <SettingsRow
          title="Lunarscribe"
          description={
            <span aria-live="polite">
              {getUpdateMessage(status, version, error)}
            </span>
          }
        >
          <Button
            variant="outline"
            disabled={isBusy || status === "ready"}
            onClick={() => void check(true)}
          >
            {status === "checking" ? (
              <Spinner aria-hidden="true" />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} strokeWidth={2} />
            )}
            Check for updates
          </Button>
          {(status === "available" || status === "downloading") && (
            <Button
              disabled={status === "downloading"}
              onClick={() => void install()}
            >
              {status === "downloading" ? (
                <Spinner aria-hidden="true" />
              ) : (
                <HugeiconsIcon icon={Download01Icon} strokeWidth={2} />
              )}
              Update to {version}
            </Button>
          )}
          {status === "ready" && (
            <Button onClick={() => window.lunarscribe.restartApp()}>
              <HugeiconsIcon icon={RotateRight01Icon} strokeWidth={2} />
              Restart to update
            </Button>
          )}
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup
        title="System"
        description="Details to include when you report a problem."
        action={
          <div className="flex shrink-0 gap-1">
            <Button
              variant="ghost"
              disabled={info === null}
              onClick={() => {
                if (info) {
                  void navigator.clipboard.writeText(formatInfo(info)).then(
                    () =>
                      toast.add({ type: "success", title: "Details copied" }),
                    () =>
                      toast.add({
                        type: "error",
                        title: "Unable to copy details",
                        description:
                          "The clipboard is not available. Try again.",
                      }),
                  );
                }
              }}
            >
              <HugeiconsIcon icon={Copy01Icon} strokeWidth={2} />
              Copy details
            </Button>
            <Button
              variant="ghost"
              // Main opens new windows in the default browser.
              onClick={() => window.open(REPORT_URL, "_blank")}
            >
              <HugeiconsIcon icon={ArrowUpRight01Icon} strokeWidth={2} />
              Report a problem
            </Button>
          </div>
        }
      >
        <SettingsBlock>
          <dl className="flex flex-col gap-2 text-sm">
            {INFO_ROWS.map((row) => (
              <div key={row.key} className="flex gap-6">
                <dt className="w-40 shrink-0">{row.label}</dt>
                <dd className="text-muted-foreground min-w-0 break-all select-text">
                  {info?.[row.key] ?? "…"}
                </dd>
              </div>
            ))}
          </dl>
        </SettingsBlock>
      </SettingsGroup>
    </SettingsPane>
  );
}
