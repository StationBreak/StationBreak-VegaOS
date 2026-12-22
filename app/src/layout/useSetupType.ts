import { useWindowDimensions } from "react-native";
import { setupType, type SetupTypeSlot } from "./typography";

/** The setup screens' type (Fire's headlineLarge, `screenBody`, `screenDetail`) at the window's width. */
export function useSetupType(): Record<
  SetupTypeSlot,
  ReturnType<typeof setupType>
> {
  const { width } = useWindowDimensions();
  return {
    headline: setupType("headline", width),
    body: setupType("body", width),
    detail: setupType("detail", width),
    subhead: setupType("subhead", width),
    tagline: setupType("tagline", width),
    note: setupType("note", width),
  };
}
