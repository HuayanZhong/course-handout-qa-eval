import { ChatOpenAI } from "@langchain/core";
import { createOpenAI } from "@ai-sdk/openai";
import OpenAI from "openai";

import { summarizeOutcomes } from "@handout/deterministic";

export const modelOk = { ChatOpenAI, createOpenAI, OpenAI, summarizeOutcomes };
