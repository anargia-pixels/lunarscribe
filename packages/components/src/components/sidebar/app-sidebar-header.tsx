import {
  BrushIcon,
  FileAddIcon,
  FolderAddIcon,
  FolderOpenIcon,
  MinusSignSquareIcon,
  Pdf01Icon,
  PlusSignIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { FluidHighlight } from "@lunarscribe/components/fluid-motion/fluid-motion";
import { Hint, type Keybind } from "@lunarscribe/components/hint/hint";
import { Button } from "@lunarscribe/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@lunarscribe/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupButton,
  InputGroupText,
} from "@lunarscribe/components/ui/input-group";
import {
  SidebarHeader,
  SidebarTrigger,
} from "@lunarscribe/components/ui/sidebar";
import { TooltipProvider } from "@lunarscribe/components/ui/tooltip";

import "./app-sidebar-header.css";

/**
 * The Lunarscribe logo above the search bar, the New menu and collapse folders. The search
 * bar opens the file palette. Import PDF joins the New menu only when `onImportPdf` is
 * given. Open file joins the New menu only when `onOpenFile` is given,
 * and collapse folders shows when `onCollapseFolders` is given. Hovering the logo shows
 * `version` when it is given. With `keybinds`, the app listens for the search key itself
 * and the hint shows its keys; `null` means unassigned.
 */
export function AppSidebarHeader({
  version,
  onNewNote,
  onOpenFile,
  onNewDrawing,
  onNewFolder,
  onImportPdf,
  onCollapseFolders,
  onSearch,
  keybinds,
}: {
  version?: string;
  onNewNote: () => void;
  onOpenFile?: () => void;
  onNewDrawing: () => void;
  onNewFolder: () => void;
  onImportPdf?: () => void;
  onCollapseFolders?: () => void;
  onSearch: () => void;
  keybinds?: { search: Keybind | null };
}) {
  const searchKeybind: Keybind | null = keybinds
    ? keybinds.search
    : { keys: ["Ctrl", "E"], aria: "Control+E" };

  const logo = (
    <h1 className="font-logo text-primary text-2xl @[14.5rem]:text-3xl">
      Lunarscribe
    </h1>
  );

  return (
    // Hover waits 800ms; moving to a neighbour within 300ms opens it instantly.
    <TooltipProvider delay={800} timeout={300}>
      <SidebarHeader data-app-sidebar-header className="relative">
        {/* The phone sidebar covers the editor's trigger, so it shows its own in the same spot. */}
        <SidebarTrigger className="absolute top-1.5 left-3 md:hidden" />
        {/* Lifts the logo row to center it on the 40px editor header row. */}
        <div className="-mt-1">
          {/* The left padding clears the sidebar trigger; narrow sidebars take a smaller logo. */}
          <div className="@container flex h-8 shrink-0 items-center gap-2 pr-2 pl-11">
            {version ? (
              <Hint label={`Version ${version}`} side="bottom">
                {logo}
              </Hint>
            ) : (
              logo
            )}
          </div>
          <div className="flex items-center gap-1 py-1.5">
            <InputGroup className="flex-1">
              <Hint
                label="Search files"
                side="bottom"
                shortcut={searchKeybind?.keys}
              >
                <InputGroupButton
                  className="h-full flex-1 justify-start"
                  aria-label="Search files"
                  aria-keyshortcuts={searchKeybind?.aria}
                  aria-haspopup="dialog"
                  onClick={onSearch}
                >
                  <InputGroupText>
                    <HugeiconsIcon icon={Search01Icon} strokeWidth={2} />
                    Search
                  </InputGroupText>
                </InputGroupButton>
              </Hint>
            </InputGroup>
            <div className="relative flex items-center gap-1">
              <FluidHighlight rows="button" className="bg-muted rounded-lg" />
              <DropdownMenu>
                <Hint label="New" side="bottom">
                  <DropdownMenuTrigger
                    render={
                      <Button variant="fluid" size="icon-sm" aria-label="New" />
                    }
                  >
                    <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
                  </DropdownMenuTrigger>
                </Hint>
                <DropdownMenuContent align="end" className="w-40">
                  <DropdownMenuItem onClick={onNewNote}>
                    <HugeiconsIcon icon={FileAddIcon} strokeWidth={2} />
                    New note
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onNewDrawing}>
                    <HugeiconsIcon icon={BrushIcon} strokeWidth={2} />
                    New drawing
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onNewFolder}>
                    <HugeiconsIcon icon={FolderAddIcon} strokeWidth={2} />
                    New folder
                  </DropdownMenuItem>
                  {onImportPdf && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={onImportPdf}>
                        <HugeiconsIcon icon={Pdf01Icon} strokeWidth={2} />
                        Import PDF
                      </DropdownMenuItem>
                    </>
                  )}
                  {onOpenFile && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={onOpenFile}>
                        <HugeiconsIcon icon={FolderOpenIcon} strokeWidth={2} />
                        Open file
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              {onCollapseFolders && (
                <Hint label="Collapse folders" side="bottom">
                  <Button
                    variant="fluid"
                    size="icon-sm"
                    aria-label="Collapse folders"
                    onClick={onCollapseFolders}
                  >
                    <HugeiconsIcon icon={MinusSignSquareIcon} strokeWidth={2} />
                  </Button>
                </Hint>
              )}
            </div>
          </div>
        </div>
      </SidebarHeader>
    </TooltipProvider>
  );
}
