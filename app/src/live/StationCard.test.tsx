import React from "react";
import { act, create } from "react-test-renderer";
import { StationCard } from "./StationCard";
import { TROUBLE_SPEC, tuningSpec } from "./stationCards";
import { STAN_COLORS, STAN_DETAIL_GREY } from "../stan/stanStyle";

const json = (element: React.ReactElement) => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(element);
  });
  const out = JSON.stringify(tree.toJSON());
  act(() => tree.unmount());
  return out;
};

describe("StationCard", () => {
  it("is an opaque full-screen Ink ground with the Fire's faces and colours", () => {
    const out = json(
      <StationCard spec={tuningSpec(7, "The Show")} bannerShown={true} />,
    );
    expect(out).toContain(`"backgroundColor":"${STAN_COLORS.dark.ink}"`);
    expect(out).toContain('"fontFamily":"Ranchers-Regular"');
    expect(out).toContain('"fontFamily":"SpaceMono-Bold"');
    expect(out).toContain(STAN_COLORS.dark.accent);
    expect(out).toContain(STAN_DETAIL_GREY);
    for (const word of ["PLEASE", "STAND BY", "TUNING CHANNEL 7", "The Show"]) {
      expect(out).toContain(word);
    }
  });

  it("speaks in full with no banner over it, and plainly with one", () => {
    expect(
      json(<StationCard spec={TROUBLE_SPEC} bannerShown={false} />),
    ).toContain(
      '"aria-label":"Technical difficulties. Playing something else shortly."',
    );
    const under = json(<StationCard spec={TROUBLE_SPEC} bannerShown={true} />);
    expect(under).toContain('"aria-label":"Technical difficulties."');
    expect(under).not.toContain('Playing something else shortly."');
  });

  it("says nothing aloud for the stand-by card: the banner says the channel", () => {
    expect(
      json(<StationCard spec={tuningSpec(7, null)} bannerShown={true} />),
    ).not.toContain('"aria-label"');
  });
});
