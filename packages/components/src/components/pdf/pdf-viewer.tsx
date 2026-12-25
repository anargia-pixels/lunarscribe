import { Pdf01Icon, SquareLock02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@lunarscribe/components/ui/alert";
import { Button } from "@lunarscribe/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@lunarscribe/components/ui/card";
import { Input } from "@lunarscribe/components/ui/input";
import { Spinner } from "@lunarscribe/components/ui/spinner";
import { errorMessage } from "@lunarscribe/utils/error-message";
import { baseNameOf } from "@lunarscribe/utils/saved-paths";
import { useEffect, useRef, useState } from "react";

import {
  type OpenPdf,
  PdfPasswordError,
  type PdfDocument,
} from "../../lib/pdf-engine";
import type { Outline } from "../editor/plugins/heading-outline-plugin";
import { PdfPages, type PdfViewerSettings } from "./pdf-pages";

export type { PdfViewerSettings } from "./pdf-pages";

export type { PdfLayout, PdfPageColor, PdfPosition } from "./pdf-view";

/** A saved PDF as the app read it. */
export type PdfSource =
  | { status: "ready"; open: OpenPdf }
  | { status: "missing" }
  | { status: "unavailable"; reason: string };

type Attempt = { password: string };

type Opened = { open: OpenPdf; attempt: Attempt | null } & (
  | { status: "open"; doc: PdfDocument }
  | { status: "locked"; isWrong: boolean }
  | { status: "failed"; reason: string }
);

/** Asks for the password of a locked PDF. It stays in memory only. */
function PasswordForm({
  name,
  isWrong,
  onSubmit,
}: {
  name: string;
  isWrong: boolean;
  onSubmit: (password: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="flex items-center gap-2">
            <HugeiconsIcon
              icon={SquareLock02Icon}
              strokeWidth={2}
              className="size-4"
            />
            Password needed
          </span>
        </CardTitle>
        <CardDescription>“{baseNameOf(name)}” is locked.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();

            const password = inputRef.current?.value;

            if (password) {
              onSubmit(password);
            }
          }}
        >
          <Input
            ref={inputRef}
            type="password"
            aria-label="PDF password"
            placeholder="Password"
            autoComplete="off"
            aria-invalid={isWrong}
          />
          <Button type="submit">Open</Button>
        </form>
        {isWrong && (
          <p role="alert" className="text-destructive mt-2">
            Wrong password. Try again.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Shows a saved PDF as one scroll of pages fitted to the width. Only the pages near the
 * viewport are rendered. `onOutlineChange` receives its table of contents for the
 * outline sidebar, and null once the PDF leaves. `source` is null while the app reads
 * the file, and its `open` must be stable.
 */
export function PdfViewer({
  name,
  source,
  onOutlineChange,
  ...settings
}: PdfViewerSettings & {
  name: string;
  source: PdfSource | null;
  onOutlineChange: (outline: Outline | null) => void;
}) {
  const open = source?.status === "ready" ? source.open : null;
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  // The password that worked, so a file changed on disk reopens without asking.
  const passwordRef = useRef<string>(undefined);

  useEffect(() => {
    if (!open) {
      return;
    }

    let isCurrent = true;
    let openedDoc: PdfDocument | null = null;
    const password = attempt?.password ?? passwordRef.current;

    open(password).then(
      (doc) => {
        if (!isCurrent) {
          doc.close();

          return;
        }

        openedDoc = doc;
        passwordRef.current = password;
        setOpened({ open, attempt, status: "open", doc });
      },
      (error) => {
        if (!isCurrent) {
          return;
        }

        setOpened(
          error instanceof PdfPasswordError
            ? {
                open,
                attempt,
                status: "locked",
                isWrong: password !== undefined,
              }
            : {
                open,
                attempt,
                status: "failed",
                reason: errorMessage(error, "The file could not be read."),
              },
        );
      },
    );

    return () => {
      isCurrent = false;
      openedDoc?.close();
    };
  }, [open, attempt]);

  const current =
    opened?.open === open && opened?.attempt === attempt ? opened : null;

  const problem =
    source?.status === "missing"
      ? {
          title: "PDF not found",
          description: `“${baseNameOf(name)}” was moved or deleted.`,
        }
      : source?.status === "unavailable"
        ? { title: "PDF unavailable", description: source.reason }
        : current?.status === "failed"
          ? { title: "PDF couldn't open", description: current.reason }
          : null;

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      {problem || current?.status === "locked" ? (
        <div className="flex h-full items-center justify-center p-8">
          <div className="w-full max-w-md">
            {problem ? (
              <Alert>
                <HugeiconsIcon icon={Pdf01Icon} strokeWidth={2} />
                <AlertTitle>{problem.title}</AlertTitle>
                <AlertDescription>{problem.description}</AlertDescription>
              </Alert>
            ) : (
              <PasswordForm
                name={name}
                isWrong={current?.status === "locked" && current.isWrong}
                onSubmit={(password) => setAttempt({ password })}
              />
            )}
          </div>
        </div>
      ) : current?.status === "open" ? (
        <PdfPages
          {...settings}
          doc={current.doc}
          name={name}
          onOutlineChange={onOutlineChange}
        />
      ) : (
        <div className="flex h-full items-center justify-center">
          <Spinner aria-label="Opening PDF" />
        </div>
      )}
    </div>
  );
}
