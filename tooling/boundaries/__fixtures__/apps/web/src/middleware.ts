import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";

export const middleware = () => ({ createServerClient, response: NextResponse });
