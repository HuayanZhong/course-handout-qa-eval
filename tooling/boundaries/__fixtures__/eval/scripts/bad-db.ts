import { Entity } from "@mikro-orm/core";
import { Pool } from "pg";
import postgres from "postgres";
import { MikroORM } from "mikroorm";

export const badDb = { Entity, Pool, postgres, MikroORM };
