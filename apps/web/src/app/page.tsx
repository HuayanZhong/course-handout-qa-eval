import { redirect } from "next/navigation";

/** 首页重定向至讲义工作台（FOMA-33 计划 v2 §3.3 / AC-01）。 */
export default function HomePage(): never {
  redirect("/handouts");
}
