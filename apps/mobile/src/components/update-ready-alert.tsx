import * as Updates from "expo-updates";
import { Alert } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";

import { PressableButton } from "@/components/pressable-button";
import { useBufferStore } from "@/stores/buffer-store";

/**
 * Offers a restart once an OTA update has downloaded, so it applies now and not on
 * the next cold start. Restarting writes pending edits first.
 */
export function UpdateReadyAlert() {
  const { isUpdatePending } = Updates.useUpdates();
  const [isDismissed, setIsDismissed] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);

  if (!isUpdatePending || isDismissed) {
    return null;
  }

  const restart = async () => {
    setIsRestarting(true);

    const { buffers, flushBuffer } = useBufferStore.getState();

    try {
      await Promise.all(buffers.map(({ id }) => flushBuffer(id)));
      await Updates.reloadAsync();
    } catch (error) {
      setIsRestarting(false);
      useBufferStore.setState({ fileError: String(error) });
    }
  };

  return (
    <Alert status="accent" className="mx-4 mb-3">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>Update ready</Alert.Title>
        <Alert.Description>
          Restart Lunarscribe to use the new version.
        </Alert.Description>
      </Alert.Content>
      <View className="gap-1">
        <PressableButton size="sm" isDisabled={isRestarting} onPress={restart}>
          Restart
        </PressableButton>
        <PressableButton
          size="sm"
          variant="ghost"
          onPress={() => setIsDismissed(true)}
        >
          Later
        </PressableButton>
      </View>
    </Alert>
  );
}
