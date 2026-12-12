import { Composition } from "remotion";
import { StyleTest } from "./StyleTest";
import { FPS, STYLE_TEST_SECONDS } from "./anim";

export function Root() {
  return (
    <Composition
      id="StyleTest"
      component={StyleTest}
      width={1920}
      height={1080}
      fps={FPS}
      durationInFrames={Math.round(STYLE_TEST_SECONDS * FPS)}
    />
  );
}
