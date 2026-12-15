import {
  MarkdownContent,
  Table,
  TableColumn,
} from "@backstage/core-components";
import { coreApis, useApi } from '@backstage/frontend-plugin-api';
import {
  Box,
  Chip,
  CircularProgress,
  DialogTitle,
  Drawer,
  IconButton,
  Link,
  makeStyles,
  Tooltip,
  Typography,
} from "@material-ui/core";
import CloseIcon from "@material-ui/icons/Close";
import LayersOutlinedIcon from "@material-ui/icons/LayersOutlined";
import RepeatIcon from "@material-ui/icons/RepeatRounded";

import { useMemo, useState } from 'react';
import {
  ALLOW_RETRY_STATES,
  DESCRIPTION_DRAWER_WIDTH,
  DESCRIPTION_TRUNCATE_LENGTH,
} from "../../constants";
import { Stack, StackState } from "../../types";

const useStyles = makeStyles((theme) => ({
  compactTable: {
    "& .MuiTableCell-sizeSmall": {
      paddingTop: theme.spacing(0.5),
      paddingBottom: theme.spacing(0.5),
    },
  },
  emptyState: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    padding: theme.spacing(6, 2),
    gap: theme.spacing(1),
  },
  emptyStateIcon: {
    fontSize: 40,
    color: theme.palette.text.secondary,
    opacity: 0.6,
  },
  neutral: {
    backgroundColor: theme.palette.grey[500],
  },
  info: {
    backgroundColor: theme.palette.info.main,
  },
  success: {
    backgroundColor: theme.palette.success.main,
  },
  danger: {
    backgroundColor: theme.palette.error.main,
  },
  warning: {
    backgroundColor: theme.palette.warning.main,
  },
}));

// Helper function to render stack state with appropriate styling
const renderState = (
  classes: ReturnType<typeof useStyles>,
  state: StackState,
) => {
  const stateToClass: Record<StackState, string> = {
    APPLYING: classes.info,
    CONFIRMED: classes.warning,
    DESTROYING: classes.info,
    DISCARDED: classes.danger,
    FAILED: classes.danger,
    FINISHED: classes.success,
    INITIALIZING: classes.info,
    NONE: classes.neutral,
    PLANNING: classes.info,
    PREPARING_APPLY: classes.info,
    PREPARING_REPLAN: classes.info,
    PREPARING: classes.info,
    QUEUED: classes.info,
    READY: classes.info,
    REPLAN_REQUESTED: classes.neutral,
    STOPPED: classes.danger,
    UNCONFIRMED: classes.warning,
  };

  const className = stateToClass[state] || classes.neutral;
  return <Chip size="small" label={state} className={className} />;
};

const renderDescription = (
  description: string | null | undefined,
  onExpand: (description: string | null) => void,
) => {
  if (!description) return <span>-</span>;
  return description.length > DESCRIPTION_TRUNCATE_LENGTH ? (
    <Typography variant="inherit" onClick={() => onExpand(description)}>
      {description.slice(0, DESCRIPTION_TRUNCATE_LENGTH)} ...
    </Typography>
  ) : (
    description
  );
};

type SpaceliftStacksTableProps = {
  stacks: Stack[];
  loading: boolean;
  triggerRun?: (stackId: string) => void;
  triggeringStackId?: string | null;
};

export const SpaceliftStacksTable = ({
  stacks,
  loading,
  triggerRun,
  triggeringStackId,
}: SpaceliftStacksTableProps) => {
  const [description, setDescription] = useState<string | null>(null);
  const classes = useStyles();
  const config = useApi(coreApis.config);
  const hostUrl = config.getString("spacelift.hostUrl");
  const readOnly = config.getOptionalBoolean("spacelift.readOnly") ?? false;

  const columns: TableColumn<Stack>[] = useMemo(
    () => [
      {
        title: "Name",
        field: "name",
        highlight: true,
        render: (row: Stack) => (
          <Link
            href={`https://${hostUrl}/stack/${row.id}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {row.name}
          </Link>
        ),
      },
      {
        title: "Description",
        field: "description",
        render: (row: Stack) =>
          renderDescription(row.description, setDescription),
      },
      {
        title: "Labels",
        field: "labels",
        render: (row: Stack) => {
          if (!row.labels.length) return <span>-</span>;
          return (
            <Box display="flex" flexWrap="wrap">
              {row.labels.map((label) => (
                <Chip
                  key={label}
                  label={label}
                  style={{ margin: "0.25rem" }}
                  size="small"
                />
              ))}
            </Box>
          );
        },
      },
      {
        title: "Current State",
        render: (row: Stack) => renderState(classes, row.state),
      },
      {
        title: "Branch",
        field: "branch",
      },
      {
        title: "Space",
        render: (row: Stack) => (
          <Link
            href={`https://${hostUrl}/spaces/${row.spaceDetails.name}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {row.spaceDetails.name}
          </Link>
        ),
      },
      {
        width: "30px",
        render: (row: Stack) => {
          if (readOnly || row.canWrite === false) return null;
          if (triggeringStackId === row.id) {
            return (
              <IconButton size="small" disabled aria-label="Triggering run">
                <CircularProgress size={18} />
              </IconButton>
            );
          }
          const showAction = ALLOW_RETRY_STATES.includes(row.state);
          if (!showAction) return null;
          return (
            <Tooltip title="Trigger run">
              <IconButton size="small" onClick={() => triggerRun?.(row.id)}>
                <RepeatIcon />
              </IconButton>
            </Tooltip>
          );
        },
      },
    ],
    [classes, hostUrl, readOnly, triggerRun, triggeringStackId],
  );

  const emptyState = (
    <Box className={classes.emptyState}>
      <LayersOutlinedIcon className={classes.emptyStateIcon} />
      <Typography variant="subtitle1">No stacks found</Typography>
      <Typography variant="body2" color="textSecondary">
        There are no Spacelift stacks to display right now.
      </Typography>
    </Box>
  );

  return (
    <>
      <Box className={classes.compactTable}>
        <Table
          title="Spacelift Stacks"
          options={{
            search: true,
            paging: true,
            pageSize: 20,
            padding: "dense",
            columnResizable: true,
            maxBodyHeight: "calc(100vh - 253px)",
            headerStyle: {
              position: "sticky",
              top: 0,
              zIndex: 1,
            },
          }}
          columns={columns}
          data={stacks}
          isLoading={loading}
          emptyContent={emptyState}
          localization={{
            body: {
              emptyDataSourceMessage: emptyState,
            },
          }}
        />
      </Box>
      <Drawer
        anchor="right"
        open={!!description}
        onClose={() => setDescription(null)}
      >
        <Box display="flex" justifyContent="space-between" alignItems="center">
          <DialogTitle
            id="dialog-title"
            style={{
              padding: "0 1rem",
              display: "flex",
              justifyContent: "space-between",
            }}
          >
            Stack description
          </DialogTitle>
          <IconButton aria-label="close" onClick={() => setDescription(null)}>
            <CloseIcon />
          </IconButton>
        </Box>
        <Box
          width={DESCRIPTION_DRAWER_WIDTH}
          padding={2}
          style={{ paddingTop: 0 }}
        >
          <MarkdownContent content={description ?? ""} />
        </Box>
      </Drawer>
    </>
  );
};
