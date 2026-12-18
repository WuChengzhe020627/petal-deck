import {
  BookOpen,
  Bookmark,
  ChartNoAxesColumn,
  FileText,
  GitFork,
  Image,
  ListTree,
  Table2,
  Users,
} from "lucide-react";
import type { CardType } from "@/types/workspace";

const icons = {
  note: FileText,
  table: Table2,
  media: Image,
  directory: Users,
  flowchart: GitFork,
  timeline: ListTree,
  accordion: BookOpen,
  metric: ChartNoAxesColumn,
  bookmark: Bookmark,
} satisfies Record<CardType, typeof FileText>;

export const cardMenu = (Object.keys(icons) as CardType[]).map((type) => ({
  type,
  icon: icons[type],
  labelKey: `cardTypes.${type}` as const,
  descKey: `cardTypes.${type}Desc` as const,
}));
