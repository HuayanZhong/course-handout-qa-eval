"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, LogIn, Settings, UserRound } from "lucide-react";
import type { AuthSession } from "@handout/contracts";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getAuthSessionStatusCopy } from "@/lib/status-copy";

export interface AccountMenuProps {
  session: AuthSession;
}

/**
 * 顶栏账号 / 登录入口（FOMA-33 T3 / AC-02 / AC-37 展示部分）：
 * 显示已登录 / 未登录 / 状态未知三种会话状态，未登录时提供登录入口；
 * 不展示 token，不提供 token 存储。
 */
export function AccountMenu({ session }: AccountMenuProps): React.ReactNode {
  const copy = getAuthSessionStatusCopy(session.status);
  const displayName =
    session.status === "authenticated"
      ? (session.user?.displayName ?? session.user?.email ?? "已登录用户")
      : copy.label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`账号状态：${copy.label}`}>
          <UserRound aria-hidden="true" />
          <span className="max-w-32 truncate">{displayName}</span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <span className="flex flex-col gap-0.5">
            <span>{displayName}</span>
            <span className="text-xs font-normal text-muted-foreground">
              账号状态：{copy.label}
            </span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {session.status === "authenticated" ? null : (
            <DropdownMenuItem asChild>
              <Link href="/login">
                <LogIn aria-hidden="true" />
                登录
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <Link href="/settings">
              <Settings aria-hidden="true" />
              设置
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
