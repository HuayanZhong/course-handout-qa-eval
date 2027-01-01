import { okAdapter } from "@/adapters/ok";
import { Page } from "@/app/page";
import { Button } from "@/components/ui/button";
import { okFeature } from "@/features/ok";

export const badBffRenderer = { okAdapter, Page, Button, okFeature };
