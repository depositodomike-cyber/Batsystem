// Import Dependencies
import {
  Menu,
  MenuButton,
  MenuItem,
  MenuItems,
  Transition,
} from "@headlessui/react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  EllipsisHorizontalIcon,
  PencilIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import clsx from "clsx";
import { useCallback, useState } from "react";

// Local Imports
import { Button } from "@/components/ui";
import { useDisclosure } from "@/hooks";
import { ConfirmModal } from "@/components/shared/ConfirmModal";
import { ConfirmMessages } from "@/components/shared/ConfirmModal";
import { EditColumn } from "../../Modals/EditColumn";
import { useBoardContext } from "../../Board.context";

// ----------------------------------------------------------------------

const confirmDeleteMessages: ConfirmMessages = {
  pending: {
    title: "Excluir esta etapa?",
    description:
      "A etapa e as atividades dela saem do quadro. Essa ação não pode ser desfeita.",
    actionText: "Excluir",
  },
  success: {
    title: "Etapa excluída",
    description: "Ela não aparece mais no quadro.",
    actionText: "Ok",
  },
  error: {
    title: "Não foi possível excluir",
    description: "Tente de novo.",
    actionText: "Tentar de novo",
  },
};

export function ActionMenu({ columnId }: { columnId: string }) {
  const { deleteColumn, moveColumn, currentBoard } = useBoardContext();
  const indice = currentBoard?.columns.findIndex((c) => c.id === columnId) ?? -1;
  const total = currentBoard?.columns.length ?? 0;
  const podeEsquerda = indice > 0;
  const podeDireita = indice >= 0 && indice < total - 1;

  const [isOpenEditModal, editModalActions] = useDisclosure(false);

  const [isOpenDeleteModal, deleteModalActions] = useDisclosure(false);

  const [deleteSuccess, setDeleteSuccess] = useState(false);
  const [deleteError, setDeleteError] = useState(false);

  const openDeleteModal = () => {
    deleteModalActions.open();
    setDeleteError(false);
    setDeleteSuccess(false);
  };

  const handleDeleteColumn = useCallback(() => {
    try {
      deleteColumn(columnId);
      setDeleteSuccess(true);
    } catch {
      setDeleteError(true);
    }
  }, [columnId, deleteColumn]);

  const deleteState = deleteError
    ? "error"
    : deleteSuccess
      ? "success"
      : "pending";

  return (
    <>
      <Menu as="div" className="relative inline-block text-start">
        <MenuButton
          as={Button}
          variant="flat"
          className="size-7 shrink-0 rounded-lg p-0"
          aria-label="Ações da etapa"
        >
          <EllipsisHorizontalIcon className="size-4.5 stroke-2" />
        </MenuButton>
        <Transition
          as={MenuItems}
          enter="transition ease-out"
          enterFrom="opacity-0 translate-y-2"
          enterTo="opacity-100 translate-y-0"
          leave="transition ease-in"
          leaveFrom="opacity-100 translate-y-0"
          leaveTo="opacity-0 translate-y-2"
          className="absolute z-100 mt-1.5 min-w-[12rem] rounded-lg border border-gray-300 bg-white py-1 shadow-lg shadow-gray-200/50 outline-hidden focus-visible:outline-hidden dark:border-dark-500 dark:bg-dark-700 dark:shadow-none ltr:right-0 rtl:left-0"
        >
          <MenuItem>
            {({ focus }) => (
              <button onClick={editModalActions.open}
                className={clsx(
                  "flex h-9 w-full items-center space-x-3 px-3 tracking-wide outline-hidden transition-colors ",
                  focus &&
                    "bg-gray-100 text-gray-800 dark:bg-dark-600 dark:text-dark-100",
                )}
              >
                <PencilIcon className="size-4.5 stroke-1" />
                <span>Editar etapa</span>
              </button>
            )}
          </MenuItem>
          <MenuItem disabled={!podeEsquerda}>
            {({ focus, disabled }) => (
              <button
                onClick={() => moveColumn(columnId, -1)}
                disabled={disabled}
                className={clsx(
                  "flex h-9 w-full items-center space-x-3 whitespace-nowrap px-3 text-start tracking-wide outline-hidden transition-colors",
                  focus &&
                    "bg-gray-100 text-gray-800 dark:bg-dark-600 dark:text-dark-100",
                  disabled && "cursor-not-allowed opacity-50",
                )}
              >
                <ArrowLeftIcon className="size-4.5 stroke-1" />
                <span>Mover para a esquerda</span>
              </button>
            )}
          </MenuItem>
          <MenuItem disabled={!podeDireita}>
            {({ focus, disabled }) => (
              <button
                onClick={() => moveColumn(columnId, 1)}
                disabled={disabled}
                className={clsx(
                  "flex h-9 w-full items-center space-x-3 whitespace-nowrap px-3 text-start tracking-wide outline-hidden transition-colors",
                  focus &&
                    "bg-gray-100 text-gray-800 dark:bg-dark-600 dark:text-dark-100",
                  disabled && "cursor-not-allowed opacity-50",
                )}
              >
                <ArrowRightIcon className="size-4.5 stroke-1" />
                <span>Mover para a direita</span>
              </button>
            )}
          </MenuItem>
          <MenuItem >
            {({ focus }) => (
              <button onClick={openDeleteModal}
                className={clsx(
                  "this:error flex h-9 w-full items-center space-x-3 px-3 tracking-wide text-this outline-hidden transition-colors dark:text-this-light ",
                  focus && "bg-this/10 dark:bg-this-light/10",
                )}
              >
                <TrashIcon className="size-4.5 stroke-1" />
                <span>Excluir etapa</span>
              </button>
            )}
          </MenuItem>
        </Transition>
      </Menu>

      <ConfirmModal
        show={isOpenDeleteModal}
        onClose={deleteModalActions.close}
        messages={confirmDeleteMessages}
        onOk={handleDeleteColumn}
        confirmLoading={false}
        state={deleteState}
      />

      <EditColumn
        columnId={columnId}
        isOpen={isOpenEditModal}
        close={editModalActions.close}
      />
    </>
  );
}

