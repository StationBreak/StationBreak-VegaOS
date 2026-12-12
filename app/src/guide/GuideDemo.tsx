import React, { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Text } from "../layout/Text";
import { useGuideColors } from "../layout/GuideThemeContext";
import { Guide } from "./Guide";
import { buildDemoGuideData, type DemoGuideData } from "./demoData";

// Mounts the guide on the synthetic engine run, so one import shows it:
//   <GuideDemo onTune={(n) => ...} onClose={() => ...} />
// Synthetic library only. It plans on mount (the engine blocks the JS thread while it runs), so "Planning" paints first.

export interface GuideDemoProps {
  readonly onTune?: (channelNumber: number) => void;
  readonly onClose?: () => void;
  readonly librarySize?: number;
}

const noop = () => undefined;

export function GuideDemo(props: GuideDemoProps) {
  const colors = useGuideColors();
  const [data, setData] = useState<DemoGuideData | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tuned, setTuned] = useState<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(
      () => setData(buildDemoGuideData(props.librarySize ?? 1000, Date.now())),
      0,
    );
    return () => clearTimeout(timer);
  }, [props.librarySize]);

  // One-minute tick for the now-line (reference spec 17, C6).
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const onTune = useMemo(
    () => (n: number) => {
      setTuned(n);
      (props.onTune ?? noop)(n);
    },
    [props.onTune],
  );

  if (data === null) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <Text style={{ fontSize: 40, color: colors.textPrimary }}>
          Planning...
        </Text>
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <Guide
        days={data.days}
        nextDays={data.nextDays}
        nowMs={nowMs}
        describe={data.describe}
        currentChannel={tuned ?? data.currentChannel}
        onTune={onTune}
        onClose={props.onClose ?? noop}
      />
    </View>
  );
}
