// Import Dependencies
import { useTranslation } from "react-i18next";
import clsx from "clsx";
import invariant from "tiny-invariant";

// Local Imports
import { Collapse } from "@/components/ui";
import { useDisclosure } from "@/hooks";
import { useThemeContext } from "@/app/contexts/theme/context";
import { CollapsibleItem } from "./CollapsibleItem";
import { MenuItem } from "./MenuItem";
import { GroupChevron } from "../GroupChevron";
import { type NavigationTree } from "@/@types/navigation";
import { isNavItemHiddenByOracle } from "@/configs/oracleModules";

// ----------------------------------------------------------------------

export function Group({
  data,
  semCabecalho = false,
}: {
  data: NavigationTree;
  /** Sem o cabeçalho fixo e sempre aberto (corpo do widget flutuante). */
  semCabecalho?: boolean;
}) {
  const [isOpened, { toggle }] = useDisclosure(true);
  const { t } = useTranslation();
  const { cardSkin } = useThemeContext();

  invariant(
    data.childs && data.childs.length > 0,
    "[Group] Group menu must have at least one child",
  );

  return (
    <div className={semCabecalho ? "py-2" : "pt-3"}>
      {!semCabecalho && (
      <div
        className={clsx(
          "sticky top-0 z-10 bg-white px-6",
          cardSkin === "bordered" ? "dark:bg-dark-900" : "dark:bg-dark-750",
        )}
      >
        <button
          onClick={toggle}
          className="dark:text-dark-300 dark:hover:text-dark-50 dark:focus:text-dark-50 mb-1.5 flex w-full cursor-pointer items-center gap-2 pt-2 text-tiny-plus font-semibold tracking-wider text-gray-500 uppercase outline-hidden hover:text-gray-900 focus:text-gray-900"
        >
          <GroupChevron open={isOpened} />
          <span>{data.transKey ? t(data.transKey) : data.title}</span>
        </button>
        <div
          className={clsx(
            "pointer-events-none absolute inset-x-0 -bottom-3 h-3 bg-linear-to-b from-white to-transparent",
            cardSkin === "bordered"
              ? "dark:from-dark-900"
              : "dark:from-dark-750",
          )}
        ></div>
      </div>
      )}
      {data.childs && data.childs.length > 0 && (
        <Collapse in={semCabecalho || isOpened}>
          <div className="flex flex-col space-y-0.5">
            {data.childs.map((item) => {
              // O Repositório é renderizado numa seção própria pela raiz do menu.
              if (item.id.endsWith(".memoria-grafo")) return null;
              // Itens de módulos ocultos do Oracle (configs/oracleModules.ts),
              // ex.: Slack.
              if (isNavItemHiddenByOracle(item.path)) return null;

              switch (item.type) {
                case "collapse":
                  return <CollapsibleItem key={item.path} data={item} />;
                case "item":
                  return <MenuItem key={item.path} data={item} />;
                default:
                  return null;
              }
            })}
          </div>
        </Collapse>
      )}
    </div>
  );
}
