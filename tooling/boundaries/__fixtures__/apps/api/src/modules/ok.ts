import { Injectable } from "@nestjs/common";

import { healthResponseSchema } from "@handout/contracts";
import { summarizeOutcomes } from "@handout/deterministic";

export const modulesOk = { Injectable, healthResponseSchema, summarizeOutcomes };
