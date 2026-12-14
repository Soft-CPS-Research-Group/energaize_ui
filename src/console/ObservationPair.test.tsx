import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ObservationPair } from "./ObservationPair";
import { runtimeRequest } from "../api/runtimeApi";

vi.mock("../api/runtimeApi", () => ({runtimeRequest:vi.fn()}));
const call = vi.mocked(runtimeRequest);
const pair = {
  available:true, scope:"hq", choices:["without_flex","with_flex"],
  primary:"without_flex", shadow:"with_flex", revision:"a".repeat(64), restrictions:[],
};
afterEach(()=>vi.resetAllMocks());

it("swaps reviewed roles in one observation-only request", async()=>{
  call.mockResolvedValue(pair);
  render(<ObservationPair siteId="hq"/>);
  const primary=await screen.findByLabelText("Primary");
  fireEvent.change(primary,{target:{value:"with_flex"}});
  expect((screen.getByLabelText("Shadow") as HTMLSelectElement).value).toBe("without_flex");
  fireEvent.click(screen.getByText("Save comparison"));
  await waitFor(()=>expect(call).toHaveBeenCalledWith(
    "/api/runtime/sites/hq/observation-policy?placement=cloud&role=pair",
    {method:"PUT",body:JSON.stringify({primary:"with_flex",shadow:"without_flex",expected_revision:pair.revision})}));
});
it("can turn off the shadow and never automatically retries a conflict", async()=>{
  call.mockResolvedValueOnce(pair).mockRejectedValueOnce(Error("Changed"))
    .mockResolvedValue({...pair,revision:"b".repeat(64)});
  render(<ObservationPair siteId="hq"/>);
  fireEvent.change(await screen.findByLabelText("Shadow"),{target:{value:""}});
  fireEvent.click(screen.getByText("Save comparison"));
  await screen.findByText(/Selection changed/);
  const writes=call.mock.calls.filter(([,init])=>init?.method==="PUT");
  expect(writes.length).toBe(1);
  expect(JSON.parse(String(writes[0][1]?.body)).shadow).toBe(null);
  expect((screen.getByText("Save comparison") as HTMLButtonElement).disabled).toBe(true);
});
it("labels withheld previews and hides stale evidence", async()=>{
  call.mockResolvedValue({...pair,scope:"battery",restrictions:["missing_phase_data"],
    last:{timestamp:new Date(Date.now()-240000).toISOString()}});
  render(<ObservationPair siteId="a"/>);
  await screen.findByText("Phase readings missing");
  expect(screen.getByText("Waiting for a recent cycle")).toBeTruthy();
});
