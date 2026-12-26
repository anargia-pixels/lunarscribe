import { File } from "expo-file-system";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { Alert, View } from "react-native";

import { importPdf } from "@/lib/documents-folder";
import { useBufferStore } from "@/stores/buffer-store";

/**
 * A PDF another app asked Lunarscribe to open. It is copied into the documents folder, as
 * Android grants access to it only for a while, then shown.
 */
export default function OpenPdfScreen() {
  const router = useRouter();
  const { uri } = useLocalSearchParams<{ uri: string }>();

  useEffect(() => {
    const open = async () => {
      try {
        const file = new File(uri);

        // Some apps address a file by an ID, such as `msf:39`, rather than by its name.
        const fileName = /\.pdf$/iu.test(file.name)
          ? file.name
          : "document.pdf";

        const name = await importPdf(file, fileName);

        useBufferStore.getState().refreshFiles();
        // The files screen stays underneath, so Back leads to it.
        router.dismissTo("/");
        router.push({ pathname: "/pdf", params: { name } });
      } catch (error) {
        router.dismissTo("/");
        Alert.alert("Unable to open the PDF", String(error));
      }
    };

    void open();
  }, [uri, router]);

  return <View className="bg-background flex-1" />;
}
