// Import Dependencies
import {
  Dialog,
  DialogPanel,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import * as Yup from "yup";
import { yupResolver } from "@hookform/resolvers/yup";
import { Controller, Resolver, useForm } from "react-hook-form";
import TextareaAutosize from "react-textarea-autosize";
import {
  ArrowUpTrayIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  DocumentTextIcon,
  InformationCircleIcon,
  PhotoIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { useEffect, useState } from "react";
import { toast } from "sonner";

// Local Imports
import { Button, Textarea } from "@/components/ui";
import { Select } from "@/components/ui/Form";
import { DatePicker } from "@/components/shared/form/Datepicker";
import {
  EventoFormModal,
  type EventoCriado,
} from "@/app/pages/ceo/agenda/EventoFormModal";
import {
  capacidadesAgendaApi,
  ehNaoConectado,
  listarCalendariosApi,
  mensagemDoErro,
  type AgendaCalendario,
} from "@/services/api/googleConectores";
import { useBoardContext } from "../../Board.context";
import {
  colors,
  PRIORITY_OPTIONS,
  type Priority,
  type Recorrencia,
  type TarefaAgenda,
  type Task,
  type Column,
  type Label,
} from "../../data";
import {
  comoData,
  prazoDoEvento,
  prazoPadrao,
  RECORRENCIA_OPCOES,
} from "../../prazos";
import { invalidarEventosAgenda } from "../../agendaTarefa";
import { LabelsField } from "./LablesField";
import { AgendaField } from "./AgendaField";
import { ColorField } from "./ColorField";
import { TitleField } from "./TitleField";

// ----------------------------------------------------------------------

const schema = Yup.object().shape({
  title: Yup.string().required("Informe o título da atividade"),
  labels: Yup.array(),
  description: Yup.string(),
  dueDate: Yup.mixed<Date>().optional(),
  priority: Yup.string().optional(),
  recorrencia: Yup.string().optional(),
  agenda: Yup.mixed<TarefaAgenda>().optional(),
  color: Yup.string().required("Escolha uma cor").oneOf(colors),
});

type FormStateType = Yup.InferType<typeof schema>;

/** Prazo com hora, 24 h. Escolher só o dia já vem com 23:00. */
const OPCOES_PRAZO = {
  enableTime: true,
  time_24hr: true,
  dateFormat: "d/m/Y H:i",
  defaultHour: 23,
  defaultMinute: 0,
};

export function EditTask({
  isOpen,
  close,
  data,
  columnData,
}: {
  isOpen: boolean;
  close: () => void;
  data: Task;
  columnData: Column;
}) {
  return (
    <Transition
      appear
      show={isOpen}
      as={Dialog}
      className="fixed inset-0 z-100 flex flex-col items-center justify-center overflow-hidden sm:px-5 sm:py-6"
      onClose={close}
    >
      <TransitionChild
        as="div"
        enter="ease-out duration-300"
        enterFrom="opacity-0"
        enterTo="opacity-100"
        leave="ease-in duration-200"
        leaveFrom="opacity-100"
        leaveTo="opacity-0"
        className="absolute inset-0 bg-gray-900/50 transition-opacity dark:bg-black/40"
      />

      <TransitionChild
        as={DialogPanel}
        enter="ease-out duration-300"
        enterFrom="opacity-0"
        enterTo="opacity-100"
        leave="ease-in duration-200"
        leaveFrom="opacity-100"
        leaveTo="opacity-0"
        className="hide-scrollbar dark:bg-dark-700 relative flex h-full w-full max-w-4xl flex-col overflow-y-auto bg-white p-4 transition-opacity duration-300 sm:rounded-lg sm:px-5"
      >
        <EditTaskForm close={close} data={data} columnData={columnData} />
      </TransitionChild>
    </Transition>
  );
}

function EditTaskForm({
  close,
  data,
  columnData,
}: {
  close: () => void;
  data: Task;
  columnData: Column;
}) {
  const { updateTask, deleteTask } = useBoardContext();
  const {
    register,
    handleSubmit,
    formState: { errors },
    control,
    setFocus,
    setValue,
    watch,
    getValues,
  } = useForm<FormStateType>({
    resolver: yupResolver(schema) as Resolver<FormStateType>,
    defaultValues: {
      title: data.title,
      labels: data.labels,
      // Do localStorage a data volta como texto; o formulário trabalha com Date.
      dueDate: comoData(data.dueDate) ?? undefined,
      color: data.color,
      description: data.description,
      priority: data.priority ?? "",
      recorrencia: data.recorrencia ?? "",
      agenda: data.agenda,
    },
  });

  const agenda = watch("agenda") as TarefaAgenda | undefined;

  // Evento ligado manda no prazo: o prazo passa a ser o fim do evento.
  const aoMudarAgenda = (v: TarefaAgenda | undefined) => {
    setValue("agenda", v);
    const p = v ? prazoDoEvento(v) : null;
    if (p) setValue("dueDate", p);
  };

  const onSubmit = (formData: FormStateType) => {
    const prazo = comoData(formData.dueDate);
    updateTask(data.id, {
      title: formData.title,
      labels: formData.labels as Label[] | undefined,
      description: formData.description,
      color: formData.color as Task["color"],
      ...(prazo ? { dueDate: prazo.toISOString() } : {}),
      // "" = sem prioridade / não repete: grava undefined (chave presente).
      priority: (formData.priority || undefined) as Priority | undefined,
      recorrencia: (formData.recorrencia || undefined) as
        | Recorrencia
        | undefined,
      agenda: formData.agenda as TarefaAgenda | undefined,
    });
    close();
  };

  useEffect(() => {
    setFocus("title");
  }, [setFocus]);

  // ---- Criar evento na agenda a partir da tarefa ----
  const [calendarios, setCalendarios] = useState<AgendaCalendario[] | null>(
    null,
  );
  const [abrindoEvento, setAbrindoEvento] = useState(false);

  const abrirCriarEvento = async () => {
    setAbrindoEvento(true);
    try {
      const [cap, cals] = await Promise.all([
        capacidadesAgendaApi(),
        listarCalendariosApi(),
      ]);
      if (!cap.eventos) {
        toast.error(
          "O Google Calendar está conectado sem permissão para criar eventos. Reconecte em Conectores.",
        );
        return;
      }
      setCalendarios(cals);
    } catch (err) {
      toast.error(
        ehNaoConectado(err)
          ? "Conecte o Google Calendar em Conectores para criar eventos."
          : mensagemDoErro(err, "Não foi possível abrir a agenda."),
      );
    } finally {
      setAbrindoEvento(false);
    }
  };

  const aoCriarEvento = (criado?: EventoCriado) => {
    if (!criado) return;
    const v: TarefaAgenda = {
      eventoId: criado.id,
      calendarioId: criado.calendarioId,
      titulo: criado.titulo,
      inicio: criado.inicio,
      fim: criado.fim,
      diaInteiro: criado.diaInteiro,
      link: criado.link,
    };
    aoMudarAgenda(v);
    // Grava já: o evento existe no Google mesmo que o usuário cancele aqui.
    const p = prazoDoEvento(v);
    updateTask(data.id, {
      agenda: v,
      ...(p ? { dueDate: p.toISOString() } : {}),
    });
    invalidarEventosAgenda();
  };

  const fimEvento =
    comoData(getValues("dueDate")) ?? comoData(data.dueDate) ?? prazoPadrao();

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      autoComplete="off"
      className="flex grow flex-col"
    >
      <div className="flex gap-3">
        <div className="pt-1">
          <CheckCircleIcon className="size-6" />
        </div>
        <div className="flex-1">
          <div className="flex items-start justify-between gap-4">
            <TitleField
              register={register}
              error={errors?.title?.message}
              listName={columnData.name}
            />
            <Button onClick={close} className="px-3 py-1.5 text-xs">
              ESC
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-5 flex gap-3">
        <div className="pt-0.5">
          <InformationCircleIcon className="size-6" />
        </div>
        <div className="flex-1">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Controller
              render={({ field }) => (
                <div>
                  <DatePicker
                    label="Prazo:"
                    placeholder="Escolha data e hora..."
                    options={OPCOES_PRAZO}
                    value={field.value as Date | undefined}
                    onChange={(datas: Date[]) => field.onChange(datas[0])}
                    disabled={!!agenda}
                  />
                  {agenda && (
                    <p className="dark:text-dark-300 mt-1 text-xs text-gray-400">
                      Definido pela agenda.
                    </p>
                  )}
                </div>
              )}
              control={control}
              name="dueDate"
            />

            <Controller
              render={({ field }) => (
                <Select
                  label="Recorrência:"
                  name={field.name}
                  value={(field.value as string) ?? ""}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  data={[
                    { label: "Não repete", value: "" },
                    ...RECORRENCIA_OPCOES,
                  ]}
                />
              )}
              name="recorrencia"
              control={control}
            />

            {/* Controller e não `register`: o Select só aceita RefObject. */}
            <Controller
              render={({ field }) => (
                <Select
                  label="Prioridade:"
                  name={field.name}
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  data={[
                    { label: "Sem prioridade", value: "" },
                    ...PRIORITY_OPTIONS,
                  ]}
                />
              )}
              name="priority"
              control={control}
            />

            <Controller
              render={({ field: { onChange, value, name } }) => (
                <LabelsField
                  onChange={onChange}
                  value={value as Label[] | undefined}
                  name={name}
                />
              )}
              control={control}
              name="labels"
            />

            <div className="lg:col-span-2">
              <AgendaField value={agenda} onChange={aoMudarAgenda} />
              {!agenda && (
                <Button
                  type="button"
                  variant="flat"
                  onClick={() => void abrirCriarEvento()}
                  disabled={abrindoEvento}
                  className="mt-2 gap-1.5 text-xs"
                >
                  <CalendarDaysIcon className="size-4" />
                  {abrindoEvento ? "Abrindo agenda…" : "Criar evento na agenda"}
                </Button>
              )}
            </div>

            <Controller
              render={({ field }) => <ColorField {...field} />}
              name="color"
              control={control}
            />
          </div>
        </div>
      </div>

      {data.cover && (
        <div className="mt-5 flex gap-3">
          <div>
            <PhotoIcon className="size-6" />
          </div>
          <div className="flex-1">
            <div>Capa:</div>
            <div className="mt-2 max-w-xs">
              <div className="min-w-0">
                <img
                  className="w-full rounded-lg object-contain"
                  src={data.cover}
                  alt={data.title}
                />
                <div className="mt-1 flex min-w-0 items-center justify-between">
                  <div className="truncate text-xs">{data.cover}</div>
                  <div className="flex gap-1">
                    <Button variant="flat" isIcon className="size-7">
                      <ArrowUpTrayIcon className="size-4" />
                    </Button>
                    <Button
                      variant="flat"
                      color="error"
                      isIcon
                      className="size-7"
                    >
                      <TrashIcon className="size-4" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mt-5 flex gap-3">
        <div className="pt-0.5">
          <DocumentTextIcon className="size-6" />
        </div>
        <div className="flex-1">
          <Textarea
            {...register("description")}
            error={errors?.description?.message}
            placeholder="Descreva a atividade"
            label="Descrição:"
            component={TextareaAutosize}
            maxRows={8}
            minRows={4}
          />
        </div>
      </div>

      <div className="grow"></div>

      <div className="mt-6 flex justify-between">
        <Button
          onClick={() => deleteTask(data.id)}
          color="error"
          className="gap-2 md:min-w-[8rem]"
        >
          <TrashIcon className="size-4.5" />
          <div className="max-md:hidden">Excluir</div>
        </Button>

        <div className="flex justify-end gap-4">
          <Button onClick={close} variant="flat" className="min-w-[8rem]">
            Cancelar
          </Button>
          <Button type="submit" color="primary" className="min-w-[8rem]">
            Salvar
          </Button>
        </div>
      </div>

      {calendarios && (
        <EventoFormModal
          aberto
          evento={null}
          inicial={{
            inicio: new Date(fimEvento.getTime() - 3600_000),
            fim: fimEvento,
            titulo: getValues("title"),
            descricao: getValues("description") || undefined,
          }}
          calendarios={calendarios}
          onFechar={() => setCalendarios(null)}
          onSalvo={aoCriarEvento}
        />
      )}
    </form>
  );
}
