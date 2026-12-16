import {
  BookOpen,
  Compass,
  Cpu,
  FileText,
  Folder,
  Layers,
  LayoutGrid,
  Palette,
  Sparkles,
} from "lucide-react";

export const SPACE_ICON_OPTIONS = [
  "sparkles",
  "layers",
  "compass",
  "book-open",
  "cpu",
  "folder",
] as const;

export function IconGlyph({
  name,
  className = "w-4 h-4",
  strokeWidth = 1.6,
}: {
  name: string;
  className?: string;
  strokeWidth?: number;
}) {
  switch (name) {
    case "sparkles":
      return <Sparkles className={className} strokeWidth={strokeWidth} />;
    case "layers":
      return <Layers className={className} strokeWidth={strokeWidth} />;
    case "compass":
      return <Compass className={className} strokeWidth={strokeWidth} />;
    case "book-open":
      return <BookOpen className={className} strokeWidth={strokeWidth} />;
    case "cpu":
      return <Cpu className={className} strokeWidth={strokeWidth} />;
    case "folder":
      return <Folder className={className} strokeWidth={strokeWidth} />;
    case "layout-grid":
      return <LayoutGrid className={className} strokeWidth={strokeWidth} />;
    case "palette":
      return <Palette className={className} strokeWidth={strokeWidth} />;
    default:
      return <FileText className={className} strokeWidth={strokeWidth} />;
  }
}
