import { Config } from "@remotion/cli/config";

// WebGL for the MapLibre basemap.
Config.setChromiumOpenGlRenderer("angle");
Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(95);
