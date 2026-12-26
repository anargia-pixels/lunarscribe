import {
  COLOR_THEMES,
  findColorTheme,
  type ColorPalette,
} from "@lunarscribe/components/themes/color-themes";
import { ListGroup, Select } from "heroui-native";
import { useRef } from "react";
import { ScrollView, View } from "react-native";
import { ScopedVariables } from "uniwind";

import { PressableListItem } from "@/components/pressable-list-item";
import type { Theme } from "@/lib/editor-types";

/** Stands for the colors written in global.css rather than a color theme. */
const DEFAULT_COLOR_THEME = { value: "default", label: "Default" };

const LABELS = {
  light: "Light theme",
  dark: "Dark theme",
} as const;

/** The five colors a color theme shows beside its name. */
const SWATCH_TOKENS = [
  "background",
  "foreground",
  "accent",
  "primary",
  "popover",
] as const;

/** The five colors of a color theme, each painted through a scoped variable so the value stays dynamic. */
function ColorThemeSwatches({ palette }: { palette: ColorPalette }) {
  return (
    <View className="flex-row gap-1">
      {SWATCH_TOKENS.map((token) => (
        <ScopedVariables key={token} variables={{ "--swatch": palette[token] }}>
          <View className="border-foreground/15 size-3.5 rounded-sm border bg-(--swatch)" />
        </ScopedVariables>
      ))}
    </View>
  );
}

/**
 * A settings row that picks the color theme for one theme. Tapping the row opens a
 * sheet that lists every color theme with its five colors.
 */
export function ColorThemeSelect({
  theme,
  colorTheme,
  onColorThemeChange,
}: {
  theme: Theme;
  colorTheme: string | null;
  onColorThemeChange: (colorTheme: string | null) => void;
}) {
  const listRef = useRef<ScrollView>(null);
  const found = findColorTheme(colorTheme);
  const selected = found?.[theme] === undefined ? undefined : found;

  const builtIn = COLOR_THEMES.filter(
    (candidate) => candidate[theme] !== undefined,
  );

  const value = selected
    ? { value: selected.id, label: selected.label }
    : DEFAULT_COLOR_THEME;

  return (
    <Select
      presentation="bottom-sheet"
      value={value}
      onValueChange={(next) => {
        if (next) {
          onColorThemeChange(
            next.value === DEFAULT_COLOR_THEME.value ? null : next.value,
          );
        }
      }}
    >
      <Select.Trigger variant="unstyled" asChild>
        <PressableListItem accessibilityLabel={LABELS[theme]}>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle>{LABELS[theme]}</ListGroup.ItemTitle>
            <ListGroup.ItemDescription>{value.label}</ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          {selected?.[theme] && (
            <ColorThemeSwatches palette={selected[theme]} />
          )}
          <ListGroup.ItemSuffix />
        </PressableListItem>
      </Select.Trigger>
      <Select.Portal>
        <Select.Overlay />
        {/* The list has its own height limit, so it scrolls inside the sheet */}
        <Select.Content
          presentation="bottom-sheet"
          detents={["auto"]}
          scrollableRef={listRef}
        >
          <Select.ListLabel>{LABELS[theme]}</Select.ListLabel>
          <ScrollView ref={listRef} className="max-h-96">
            <Select.Item {...DEFAULT_COLOR_THEME} />
            {builtIn.map((colorTheme) => (
              <Select.Item
                key={colorTheme.id}
                value={colorTheme.id}
                label={colorTheme.label}
              >
                <View className="flex-1 flex-row items-center gap-3">
                  {colorTheme[theme] && (
                    <ColorThemeSwatches palette={colorTheme[theme]} />
                  )}
                  <Select.ItemLabel />
                </View>
                <Select.ItemIndicator />
              </Select.Item>
            ))}
          </ScrollView>
        </Select.Content>
      </Select.Portal>
    </Select>
  );
}
