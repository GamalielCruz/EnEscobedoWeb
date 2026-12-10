"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const panelVariants = cva(
  "rounded-none border-2 border-gray-200 bg-white text-[#09193B]",
  {
    variants: {
      density: {
        default: "",
        compact: "",
      },
      tone: {
        default: "",
        subtle: "bg-[#fafafa]",
        danger: "border-[#EB1902] bg-[#fff8f7]",
      },
    },
    defaultVariants: {
      density: "default",
      tone: "default",
    },
  }
);

const statusPillVariants = cva(
  "inline-flex items-center gap-1 rounded-none border-2 px-2 py-0.5 text-[10px] font-black uppercase leading-5 tracking-wide",
  {
    variants: {
      tone: {
        neutral: "border-gray-200 bg-white text-gray-600",
        brand: "border-[#EB1902] bg-[#fff3f0] text-[#EB1902]",
        success: "border-[#09193B]/20 bg-[#eff2ff] text-[#09193B]",
        warning: "border-[#EB1902] bg-[#EB1902] text-white",
        accent: "border-[#20096F] bg-[#eff2ff] text-[#20096F]",
        danger: "border-[#EB1902] bg-[#EB1902] text-white",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  }
);

export function DashboardPanel({
  className,
  density,
  tone,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof panelVariants>) {
  return <section className={cn(panelVariants({ density, tone }), className)} {...props} />;
}

export function DashboardPanelHeader({
  className,
  align = "default",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { align?: "default" | "spread" }) {
  return (
    <div
      className={cn(
        "flex gap-3 border-b-2 border-gray-200 px-5 py-4",
        align === "spread"
          ? "flex-col md:flex-row md:items-start md:justify-between"
          : "flex-col",
        className
      )}
      {...props}
    />
  );
}

export function DashboardPanelBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 py-4", className)} {...props} />;
}

export function DashboardEyebrow({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn(
        "text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]",
        className
      )}
      {...props}
    />
  );
}

export function DashboardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={cn(
        "text-[18px] font-black tracking-tight text-[#09193B]",
        className
      )}
      {...props}
    />
  );
}

export function DashboardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm leading-5 text-gray-500", className)} {...props} />;
}

export function DashboardStatusPill({
  className,
  tone,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof statusPillVariants>) {
  return <Badge className={cn(statusPillVariants({ tone }), className)} {...props} />;
}

export function DashboardEmptyState({
  className,
  title,
  description,
}: {
  title: string;
  description: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-none border-2 border-dashed border-gray-300 bg-white px-4 py-10 text-center",
        className
      )}
    >
      <p className="text-sm font-black uppercase tracking-wide text-[#09193B]">{title}</p>
      <p className="mt-1 text-sm text-gray-500">{description}</p>
    </div>
  );
}

export function DashboardMetricValue({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn(
        "text-[24px] font-black tracking-tight text-[#09193B]",
        className
      )}
      {...props}
    />
  );
}
