import pdfiumWasm from "@embedpdf/pdfium/pdfium.wasm";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Typography, useThemeColor } from "heroui-native";
import { ChevronLeft, PanelRight } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { DarkmodeToggle } from "@/components/darkmode-toggle";
import { createPageStartScript } from "@/components/editor-webview";
import PdfDom from "@/components/pdf-dom";
import { PressableButton } from "@/components/pressable-button";
import { useColorPalette } from "@/components/use-color-palette";
import { readPdfBase64 } from "@/lib/documents-folder";
import { useAppearanceStore } from "@/stores/appearance-store";

/** PDFium's binary, which ships as a bundled asset, so PDFs open offline. */
async function readPdfium() {
  const asset = await Asset.fromModule(pdfiumWasm).downloadAsync();

  if (!asset.localUri) {
    throw new Error("The PDF renderer is missing.");
  }

  return new File(asset.localUri).base64();
}

/** A saved PDF, read only; the file list renames, moves, and deletes it. */
export default function PdfScreen() {
  const router = useRouter();
  const { name } = useLocalSearchParams<{ name: string }>();
  const foreground = useThemeColor("foreground");
  const theme = useAppearanceStore((state) => state.theme);
  const palette = useColorPalette();
  const [isOutlineOpen, setOutlineOpen] = useState(false);

  // Only the first page load reads it, so it stays fixed like Expo's initial props.
  const [pageStartScript] = useState(() =>
    createPageStartScript({ name, theme, palette, isOutlineOpen: false }, [
      "onOutlineOpenChange",
      "readPdf",
      "readPdfium",
    ]),
  );

  return (
    <View className="bg-background pt-safe pb-safe flex-1">
      <View className="border-border h-12 flex-row items-center gap-1 border-b px-2">
        <PressableButton
          variant="ghost"
          size="sm"
          isIconOnly
          accessibilityLabel="Back to files"
          onPress={() => router.back()}
        >
          <ChevronLeft size={20} color={foreground} />
        </PressableButton>
        <Typography
          type="body-sm"
          align="center"
          truncate
          accessibilityLabel="File path"
          className="flex-1"
        >
          {`lunarscribe / ${name}`}
        </Typography>
        <PressableButton
          variant="ghost"
          size="sm"
          isIconOnly
          accessibilityLabel="Toggle outline"
          onPress={() => setOutlineOpen((open) => !open)}
        >
          <PanelRight size={18} color={foreground} />
        </PressableButton>
        <DarkmodeToggle />
      </View>
      <PdfDom
        name={name}
        theme={theme}
        palette={palette}
        isOutlineOpen={isOutlineOpen}
        onOutlineOpenChange={async (open) => setOutlineOpen(open)}
        readPdf={readPdfBase64}
        readPdfium={readPdfium}
        dom={{
          useExpoDOMWebView: false,
          injectedJavaScriptBeforeContentLoaded: pageStartScript,
          containerStyle: { flex: 1 },
          // The viewer scrolls and zooms inside the page.
          bounces: false,
          overScrollMode: "never",
          contentInsetAdjustmentBehavior: "never",
        }}
      />
    </View>
  );
}
