import { useState, type DragEvent } from "react";
import { ColorDot } from "@/components/ui/color-dot";
import { Count } from "@/components/ui/count";
import { Figure } from "@/components/ui/figure";
import { ScrollFades } from "@/components/ui/scroll-fades";
import type { LeadRecord } from "./crm-storage";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { LeadCard } from "./LeadCard";
import { LEAD_STAGE } from "./lead-ui";
import type { LeadStage } from "@/shared/vocabularies";

/** The pipeline: one column per stage; a lead dropped on another column moves to that stage. */
export function LeadBoard({
  leads,
  today,
  money,
  movingLeadId,
  onMove,
  onOpen,
  onActivity,
  onEdit,
  onDelete,
}: {
  leads: LeadRecord[];
  /** The business day, for whether a follow-up is due. */
  today: string;
  money: (value: number) => string;
  /** The lead whose stage change is being saved: it cannot be dragged meanwhile. */
  movingLeadId: string | null;
  onMove: (lead: LeadRecord, stage: LeadStage) => void;
  onOpen: (lead: LeadRecord) => void;
  onActivity: (lead: LeadRecord) => void;
  onEdit: (lead: LeadRecord) => void;
  onDelete: (lead: LeadRecord) => void;
}) {
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<LeadStage | null>(null);

  const handleDragStart = (event: DragEvent, lead: LeadRecord) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", lead.id);
    setDraggedLeadId(lead.id);
  };

  const handleDrop = (event: DragEvent, stage: LeadStage) => {
    event.preventDefault();
    const leadId = draggedLeadId || event.dataTransfer.getData("text/plain");
    const lead = leads.find((candidate) => candidate.id === leadId);
    setDraggedLeadId(null);
    setDragOverStage(null);
    if (lead) onMove(lead, stage);
  };

  return (
    <ScrollFades axis="x" viewportClassName="pb-2">
      {/* Five stages fit a 1440px window; a narrower one scrolls the board sideways. */}
      <div className="grid min-w-[62rem] grid-cols-5 gap-3">
        {LEAD_STAGE.options().map(({ value: stage, label, tone }) => {
          const column = leads.filter((lead) => lead.stage === stage);
          const columnValue = column.reduce(
            (sum, lead) => sum + (lead.valueEstimate ?? 0),
            0,
          );
          const isDropTarget = dragOverStage === stage;

          return (
            <section
              key={stage}
              aria-label={label}
              data-stage={stage}
              className={cn(
                "min-h-[22rem] rounded-lg border-hairline border-border bg-fill-sunken p-2 transition-[border-color,background-color] duration-fast ease-kleaf",
                isDropTarget && "border-primary/60 bg-accent-soft",
              )}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragOverStage(stage);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                  setDragOverStage(null);
                }
              }}
              onDrop={(event) => handleDrop(event, stage)}
            >
              {/* The stage's name is never cut: its value drops under it in a narrow column. */}
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 px-[var(--radius-lg)] pt-1">
                <div className="flex items-center gap-2">
                  <ColorDot tone={tone} />
                  <h2 className="text-control font-medium">{label}</h2>
                  <Count>{column.length}</Count>
                </div>
                <Figure className="shrink-0 text-xs text-muted-foreground">
                  {money(columnValue)}
                </Figure>
              </div>

              <div className="space-y-2">
                {column.length === 0 ? (
                  <p
                    className={cn(
                      "px-3 py-6 text-center text-xs text-muted-foreground",
                      isDropTarget && "text-accent-ink",
                    )}
                  >
                    {draggedLeadId ? t("Drop lead here") : t("No leads in this stage")}
                  </p>
                ) : null}

                {column.map((lead) => (
                  <LeadCard
                    key={lead.id}
                    lead={lead}
                    today={today}
                    money={money}
                    isDragging={draggedLeadId === lead.id}
                    isMoving={movingLeadId === lead.id}
                    onDragStart={(event) => handleDragStart(event, lead)}
                    onDragEnd={() => {
                      setDraggedLeadId(null);
                      setDragOverStage(null);
                    }}
                    onOpen={() => onOpen(lead)}
                    onActivity={() => onActivity(lead)}
                    onEdit={() => onEdit(lead)}
                    onDelete={() => onDelete(lead)}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </ScrollFades>
  );
}
