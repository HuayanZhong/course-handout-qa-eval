import { createServerClient } from "@supabase/ssr";
import { app } from "electron";
import { NextResponse } from "next/server";
import { createElement } from "react";
import { renderToString } from "react-dom";

export const badWeb = { createServerClient, app, NextResponse, createElement, renderToString };
