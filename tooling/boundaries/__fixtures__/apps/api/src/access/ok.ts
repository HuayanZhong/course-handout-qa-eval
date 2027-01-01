import { Controller } from "@nestjs/common";
import { Entity } from "@mikro-orm/core";
import { createClient } from "@supabase/supabase-js";
import { Pool } from "pg";

import { healthResponseSchema } from "@handout/contracts";

export const accessOk = { Controller, Entity, createClient, Pool, healthResponseSchema };
