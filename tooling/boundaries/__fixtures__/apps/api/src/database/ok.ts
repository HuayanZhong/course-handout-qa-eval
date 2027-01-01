import { Entity } from "@mikro-orm/core";
import { createClient } from "@supabase/supabase-js";
import { Pool } from "pg";

export const databaseOk = { Entity, createClient, Pool };
