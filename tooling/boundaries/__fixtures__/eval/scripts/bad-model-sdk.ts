import { createOpenAI } from "@ai-sdk/openai";
import { ChatOpenAI } from "@langchain/core";
import { ChatOpenAI as LangChain } from "langchain";
import OpenAI from "openai";

export const badModelSdk = { createOpenAI, ChatOpenAI, LangChain, OpenAI };
