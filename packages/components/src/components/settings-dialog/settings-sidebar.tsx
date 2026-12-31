import {
  Database01Icon,
  InformationCircleIcon,
  KeyboardIcon,
  PaintBoardIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@lunarscribe/components/ui/sidebar";

export type SettingsSection =
  | "appearances"
  | "keybinds"
  | "syncing"
  | "storage"
  | "about";

type SectionLink = {
  section: SettingsSection;
  label: string;
  icon: IconSvgElement;
};

/** Each section's name, used in the settings sidebar and the settings window's breadcrumb. */
export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  appearances: "Appearance",
  keybinds: "Keybinds",
  syncing: "Syncing",
  storage: "Storage",
  about: "About",
};

const GROUPS: { label: string; links: SectionLink[] }[] = [
  {
    label: "Personalize",
    links: [
      {
        section: "appearances",
        label: SETTINGS_SECTION_LABELS.appearances,
        icon: PaintBoardIcon,
      },
      {
        section: "keybinds",
        label: SETTINGS_SECTION_LABELS.keybinds,
        icon: KeyboardIcon,
      },
    ],
  },
  {
    label: "Data",
    links: [
      {
        section: "syncing",
        label: SETTINGS_SECTION_LABELS.syncing,
        icon: RefreshIcon,
      },
      {
        section: "storage",
        label: SETTINGS_SECTION_LABELS.storage,
        icon: Database01Icon,
      },
    ],
  },
];

function SectionButton({
  link,
  isActive,
  onSectionChange,
}: {
  link: SectionLink;
  isActive: boolean;
  onSectionChange: (section: SettingsSection) => void;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        className="max-sm:justify-center"
        title={link.label}
        aria-current={isActive ? "page" : undefined}
        onClick={() => onSectionChange(link.section)}
      >
        <HugeiconsIcon icon={link.icon} strokeWidth={2} />
        <span className="max-sm:sr-only">{link.label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/**
 * Settings navigation listing the sections of the settings window in labelled
 * groups, with About at the bottom; it never collapses. Keybinds and About are
 * listed only when `hasKeybinds` and `hasAbout` are set.
 */
export function SettingsSidebar({
  section,
  onSectionChange,
  hasKeybinds,
  hasAbout,
}: {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  hasKeybinds: boolean;
  hasAbout: boolean;
}) {
  return (
    <Sidebar collapsible="none" className="max-md:w-44 max-sm:w-12">
      <SidebarContent>
        {GROUPS.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel className="max-sm:sr-only">
              {group.label}
            </SidebarGroupLabel>
            <SidebarMenu>
              {group.links
                .filter((link) => hasKeybinds || link.section !== "keybinds")
                .map((link) => (
                  <SectionButton
                    key={link.section}
                    link={link}
                    isActive={section === link.section}
                    onSectionChange={onSectionChange}
                  />
                ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      {hasAbout && (
        <SidebarFooter>
          <SidebarMenu>
            <SectionButton
              link={{
                section: "about",
                label: SETTINGS_SECTION_LABELS.about,
                icon: InformationCircleIcon,
              }}
              isActive={section === "about"}
              onSectionChange={onSectionChange}
            />
          </SidebarMenu>
        </SidebarFooter>
      )}
    </Sidebar>
  );
}
