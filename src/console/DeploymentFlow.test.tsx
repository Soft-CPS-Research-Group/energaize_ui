import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi, afterEach } from "vitest";
import { CycleFlow, forecastPublication, type Feed } from "./DeploymentFlow";
import { FlexibilityForecasts } from "./DeploymentFlexibility";

const cycle = (second: number) => {
  const timestamp = `2026-11-23T02:00:${second}Z`;
  return {
    id: timestamp,
    timestamp,
    truncated: false,
    payload: {
      entities: {
        meter: {
          parameters: {
            power: {
              parameter_type_id: "power",
              measurement_unit: "kW",
              final_values: [{ value: second }],
            },
          },
        },
      },
    },
  };
};
it("follows new cycles, preserves a pinned reading, and displays the check independently", () => {
  const first = cycle(10),
    second = cycle(25);
  const batch: Feed = {
    site_id: "site",
    checked_at: first.timestamp,
    available: true,
    messages: [first],
    period_seconds: 15,
  };
  const { rerender } = render(<CycleFlow kind="write" batch={batch} />);
  expect(screen.getByText("10 kW")).toBeVisible();
  expect(screen.getByText("15 seconds")).toBeVisible();
  fireEvent.click(
    within(screen.getByRole("navigation")).getAllByRole("button")[0],
  );
  rerender(
    <CycleFlow
      kind="write"
      batch={{
        ...batch,
        checked_at: second.timestamp,
        messages: [second, first],
      }}
    />,
  );
  expect(screen.getByText("10 kW")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Follow latest" }));
  expect(screen.getByText("25 kW")).toBeVisible();
  expect(screen.getByText("Original JSON").parentElement).not.toHaveAttribute(
    "open",
  );
});
it("keeps disabled and historical flexibility results distinct for each charger", () => {
  const result = {
    windows: [
      {
        starts_at: "2026-11-23T10:00:00Z",
        ends_at: "2026-11-23T12:00:00Z",
        duration_minutes: 45,
        sample_count: 12,
      },
    ],
    session_count: 14,
  };
  render(
    <FlexibilityForecasts
      rows={[
        {
          id: "a",
          name: "Garage",
          forecast: {
            asset_id: "a",
            state: "disabled",
            jobs: [],
            prediction: null,
          },
        },
        {
          id: "b",
          name: "Outdoor",
          forecast: {
            asset_id: "b",
            state: "completed",
            jobs: [],
            prediction: {
              usable: false,
              generated_at: "2026-11-20T01:00:00Z",
              valid_until: "2026-11-21T01:00:00Z",
              result,
            },
          },
        },
      ]}
    />,
  );
  expect(screen.getByText("Forecasting disabled")).toBeVisible();
  expect(screen.getByText(/Previous forecast/)).toBeVisible();
  expect(screen.getByText("45 min")).toBeVisible();
});

it("keeps a linked receipt separate from live polling and shows its proposed value", () => {
  const frame = cycle(10);
  const batch: Feed = {site_id: "test", available: true, checked_at: frame.timestamp, messages: [{...frame, inference_decision: {providers:["TensorRTNative"], actions:[{action_name:"reference_kw",value:2.2404000759124756, unit:"kW"}]}}]};
  render(<CycleFlow kind="decision" batch={batch} recordedCycle={frame.timestamp}/>);
  expect(screen.getByText("Returned to Percepta")).toBeVisible();
  expect(screen.getByText("2.2404 kW")).toBeVisible();
  expect(screen.queryByText("Follow latest")).toBeNull();
});

afterEach(()=>vi.unstubAllGlobals());
it("expires publications even when the horizon extends into tomorrow",()=>{
  const target="2026-12-14T03:15:00Z", published="2026-12-14T03:16:00Z";
  const receipt={mode:"observe",timestamp:"2026-12-14T03:30:00Z",dispatched:false,dispatch_authorized:false,
    primary:{state:"proposed"},shadow:{state:"proposed"},selected:"primary",fail_safe:{state:"passed"},
    forecast:{target,published,net_kw:0}};
  const now=Date.parse(receipt.timestamp);
  expect(forecastPublication(receipt,now)).toBe(published);
  expect(forecastPublication(receipt,now+4*60000)).toBeUndefined();
  expect(forecastPublication({...receipt,forecast:{target,published:"2026-12-14T03:31:00Z",net_kw:1}},now)).toBeUndefined();
  expect(forecastPublication({...receipt,forecast:{target:published,published,net_kw:1}},now)).toBeUndefined();
});

it("loads only the confirmed forecast from Telemetry and rejects generated or unrelated series",async()=>{
  const published="2026-12-14T03:16:00Z", timestamp="2026-12-14T03:30:00Z";
  const parameters=Object.fromEntries(["power","other","wrong","generated"].map(name=>[name,{
    measurement_unit:"kW",parameter_type_id:name,generated:true,final_values:[],
  }]));
  const batch:Feed={site_id:"house",available:true,checked_at:timestamp,messages:[
    {timestamp,id:timestamp,truncated:false,payload:{entities:{PR01:{entity_type_id:"forecast_service",parameters}}}},
  ]};
  const call=vi.fn(async(url:string)=>Response.json({
    site_id:url.includes("/other/")?"other-site":"house",source_status:"linked",
    vintages:[{issued_at:url.includes("/wrong/")?timestamp:published,unit:"kW",generated:url.includes("/generated/"),
      quality:"available",intervals:[{period_start:"2026-12-14T03:15:00Z",period_end:"2026-12-14T03:30:00Z",value:0}]}],
  }));
  vi.stubGlobal("fetch",call);
  render(<CycleFlow kind="delivery" batch={batch} publication={published}/>);
  expect(await screen.findByText(/0 – 0 kW/)).toBeVisible();
  expect(screen.getAllByRole("img")).toHaveLength(1);
  expect(screen.getByRole("alert")).toBeVisible();
  expect(call).toHaveBeenCalledTimes(4);
  const query=new URL(call.mock.calls[0][0],"http://localhost");
  expect(query.pathname).toBe("/telemetry-api/api/measurements/sites/house/forecasts/PR01/power/series");
  expect(query.searchParams.get("from_ts")).toBe(published);
  expect(query.searchParams.get("limit")).toBe("1");
});
