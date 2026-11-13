import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminTeam,
  deleteAdminTeam,
  listTeamsWithCounts,
  updateAdminTeam,
} from "@/features/admin/server/adminRepository";
import {
  adminErrorResponse,
  readJsonObject,
  readTeamId,
} from "@/features/admin/server/http";
import { ALL_TEAM_MODULES, type TeamModuleKey } from "@/features/admin/types";

function parseModules(raw: unknown): TeamModuleKey[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid = raw.filter((m): m is TeamModuleKey =>
    (ALL_TEAM_MODULES as string[]).includes(m as string),
  );
  return valid;
}

/** 0~6 정수만 — 그 밖은 바꾸지 않음 */
function parseDow(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 6 ? raw : undefined;
}

export async function GET(request: NextRequest) {
  try {
    return NextResponse.json({
      teams: await listTeamsWithCounts(readTeamId(request.url)),
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await readJsonObject(request)) as {
      id?: unknown;
      name?: unknown;
      description?: unknown;
      modules?: unknown;
      reportStartDow?: unknown;
      reportEndDow?: unknown;
    };
    if (typeof body.id !== "string" || typeof body.name !== "string") {
      return NextResponse.json(
        { message: "팀 ID와 이름을 입력해 주세요." },
        { status: 400 },
      );
    }
    return NextResponse.json(
      {
        team: await createAdminTeam({
          id: body.id.trim(),
          name: body.name,
          description:
            typeof body.description === "string" ? body.description : undefined,
          modules: parseModules(body.modules),
          reportStartDow: parseDow(body.reportStartDow),
          reportEndDow: parseDow(body.reportEndDow),
        }),
      },
      { status: 201 },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = (await readJsonObject(request)) as {
      id?: unknown;
      name?: unknown;
      description?: unknown;
      status?: unknown;
      modules?: unknown;
      reportStartDow?: unknown;
      reportEndDow?: unknown;
    };
    if (
      typeof body.id !== "string" ||
      typeof body.name !== "string" ||
      (body.status !== "active" && body.status !== "archived")
    ) {
      return NextResponse.json(
        { message: "팀 ID, 이름과 상태를 확인해 주세요." },
        { status: 400 },
      );
    }
    return NextResponse.json({
      team: await updateAdminTeam({
        id: body.id.trim(),
        name: body.name,
        description:
          typeof body.description === "string" ? body.description : undefined,
        status: body.status,
        modules: parseModules(body.modules),
        reportStartDow: parseDow(body.reportStartDow),
        reportEndDow: parseDow(body.reportEndDow),
      }),
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = (await readJsonObject(request)) as { id?: unknown };
    if (typeof body.id !== "string" || !body.id.trim()) {
      return NextResponse.json(
        { message: "삭제할 팀 ID를 입력해 주세요." },
        { status: 400 },
      );
    }
    await deleteAdminTeam(body.id.trim());
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
