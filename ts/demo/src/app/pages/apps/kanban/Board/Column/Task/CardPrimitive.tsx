// Import Dependencies
import clsx from "clsx";
import { HiOutlineChatAlt, HiOutlineTag } from "react-icons/hi";

// Local Imports
import { Badge, Box } from "@/components/ui";
import { formatNumber } from "@/utils/formatNumber";
import { PRIORITY_META, Task } from "../../../data";
import { TarefaMeta } from "../../../TarefaMeta";

// ----------------------------------------------------------------------
// Corpo do cartão. Responsáveis (members) não aparecem mais: os dados
// antigos continuam guardados, só deixam de ser mostrados.
// ----------------------------------------------------------------------

export function CardPrimitive({
  data,
  concluida = false,
}: {
  data: Task;
  concluida?: boolean;
}) {
  const { title, color, cover, labels, attachmentsCount, commentsCount, priority } =
    data;

  return (
    <Box
      className={clsx(
        "flex flex-col rounded-lg",
        color !== "neutral" &&
          `this:${color} bg-this/10 dark:bg-this-lighter/10`,
      )}
    >
      {cover && (
        <div className="relative h-44 w-full p-1">
          <img
            src={cover}
            alt={title}
            className="pointer-events-none h-full w-full rounded-md object-cover object-center"
          />
        </div>
      )}
      <div className="px-2.5 pt-1.5 pb-2">
        <h3
          className={clsx(
            "line-clamp-2 font-medium tracking-wide",
            color === "neutral"
              ? "dark:text-dark-100 text-gray-800"
              : `this:${color} text-this dark:text-this-lighter`,
          )}
        >
          {title}
        </h3>

        <TarefaMeta task={data} concluida={concluida} className="pt-1.5" />

        {(priority || (labels && labels.length > 0)) && (
          <div className="flex flex-wrap items-center gap-1 pt-2">
            {priority && (
              <span
                className={clsx(
                  "text-tiny-plus mr-1 flex items-center gap-1 font-medium",
                  PRIORITY_META[priority].text,
                )}
              >
                <span
                  className={clsx(
                    "size-2 rounded-full",
                    PRIORITY_META[priority].dot,
                  )}
                />
                {PRIORITY_META[priority].label}
              </span>
            )}

            {labels &&
              labels.length > 0 &&
              labels.map((label) => (
                <Badge
                  key={label.id}
                  color={label.color}
                  variant={label.color === "neutral" ? "filled" : "soft"}
                >
                  {label.text}
                </Badge>
              ))}
          </div>
        )}

        {(attachmentsCount && attachmentsCount > 0) ||
        (commentsCount && commentsCount > 0) ? (
          <div className="dark:text-dark-300 flex items-center justify-end gap-2 pt-3 text-xs text-gray-400">
            {attachmentsCount && attachmentsCount > 0 ? (
              <div className="flex items-center gap-0.5">
                <HiOutlineTag className="size-3.5" />
                <span>{formatNumber(attachmentsCount)}</span>
              </div>
            ) : undefined}
            {commentsCount && commentsCount > 0 ? (
              <div className="flex items-center gap-0.5">
                <HiOutlineChatAlt className="size-3.5" />
                <span>{formatNumber(commentsCount)}</span>
              </div>
            ) : undefined}
          </div>
        ) : null}
      </div>
    </Box>
  );
}
