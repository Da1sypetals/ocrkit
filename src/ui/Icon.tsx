import { Image, token } from "nsh";
import type { ImageAsset } from "nsh";
import check from "../../assets/icons/check.svg";
import copy from "../../assets/icons/copy.svg";
import download from "../../assets/icons/download.svg";
import palette from "../../assets/icons/palette.svg";
import power from "../../assets/icons/power.svg";
import refresh from "../../assets/icons/refresh.svg";
import search from "../../assets/icons/search.svg";
import trash from "../../assets/icons/trash.svg";
import x from "../../assets/icons/x.svg";

export const ICONS = {
  download,
  power,
  x,
  trash,
  copy,
  palette,
  refresh,
  check,
  search,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon(props: {
  name: IconName;
  size?: number;
  tint?: string;
  label?: string;
}) {
  const size = props.size ?? 16;
  return (
    <Image
      src={ICONS[props.name] as ImageAsset}
      accessibilityLabel={props.label ?? props.name}
      style={{
        width: size,
        height: size,
        tintColor: props.tint ?? token("foreground"),
      }}
    />
  );
}
