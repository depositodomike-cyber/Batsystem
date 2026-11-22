// Import Dependencies
import clsx from "clsx";
import { NavLink, useRouteLoaderData } from "react-router";
import invariant from "tiny-invariant";
import { useTranslation } from "react-i18next";

// Local Imports
import { Badge } from "@/components/ui";
import { useBreakpointsContext } from "@/app/contexts/breakpoint/context";
import { useSidebarContext } from "@/app/contexts/sidebar/context";
import { NavigationTree } from "@/@types/navigation";
import {
  DISABLED_MENU_CLASS,
  isNavItemTemporarilyDisabled,
} from "@/app/data/temporarilyDisabledFeatures";

// ----------------------------------------------------------------------

export function MenuItem({ data }: { data: NavigationTree }) {
  const { id, transKey, path, title } = data;
  const { t } = useTranslation();
  const { lgAndDown } = useBreakpointsContext();
  const { close } = useSidebarContext();

  invariant(path, `[MenuItem] Path is required for navigation item`);

  const label = transKey ? t(transKey) : title;
  const info = useRouteLoaderData("root")?.[id]?.info;

  const handleMenuItemClick = () => lgAndDown && close();
  const disabled = isNavItemTemporarilyDisabled(id, path);

  const body = (isActive: boolean) => (
    <div
      data-menu-active={disabled ? false : isActive}
      className="flex min-w-0 items-center justify-between gap-2.5 text-xs tracking-wide"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div
          className={clsx(
            !disabled && isActive
              ? "bg-primary-600 opacity-80 dark:bg-primary-400"
              : "opacity-50 transition-all",
            "size-2 rounded-full border border-current",
          )}
        />
        <span className="truncate">{label}</span>
      </div>
      {info && info.val && (
        <Badge
          color={info.color}
          className="h-5 min-w-[1.25rem] shrink-0 rounded-full p-[5px]"
        >
          {info.val}
        </Badge>
      )}
    </div>
  );

  return (
    <div className="relative flex">
      {disabled ? (
        <div
          aria-disabled="true"
          className={clsx(
            "dark:text-dark-200 min-w-0 flex-1 rounded-md px-3 py-2 font-medium text-gray-800 outline-hidden",
            DISABLED_MENU_CLASS,
          )}
        >
          {body(false)}
        </div>
      ) : (
        <NavLink
          to={path}
          onClick={handleMenuItemClick}
          className={({ isActive }) =>
            clsx(
              "group min-w-0 flex-1 rounded-md px-3 py-2 font-medium outline-hidden transition-colors ease-in-out",
              isActive
                ? "text-primary-600 dark:text-primary-400 bg-primary-500/10 dark:bg-primary-500/10"
                : "text-gray-800 hover:bg-gray-100 hover:text-gray-950 focus:bg-gray-100 focus:text-gray-950 dark:text-dark-200 dark:hover:bg-dark-300/10 dark:hover:text-dark-50 dark:focus:bg-dark-300/10",
            )
          }
        >
          {({ isActive }) => body(isActive)}
        </NavLink>
      )}
    </div>
  );
}
