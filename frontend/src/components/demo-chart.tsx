import * as React from "react"
import { Area, AreaChart, CartesianGrid, XAxis } from "recharts"

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
const chartData =[
  {
      "date": "2025-02-26",
      "solar": 310,
      "wind": 48,
      "bess": 138,
      "greenHydrogen": 17
  },
  {
      "date": "2025-02-27",
      "solar": 235,
      "wind": 35,
      "bess": 83,
      "greenHydrogen": 19
  },
  {
      "date": "2025-02-28",
      "solar": 399,
      "wind": 22,
      "bess": 94,
      "greenHydrogen": 17
  },
  {
      "date": "2025-03-01",
      "solar": 223,
      "wind": 33,
      "bess": 178,
      "greenHydrogen": 13
  },
  {
      "date": "2025-03-02",
      "solar": 382,
      "wind": 26,
      "bess": 90,
      "greenHydrogen": 20
  },
  {
      "date": "2025-03-03",
      "solar": 248,
      "wind": 40,
      "bess": 173,
      "greenHydrogen": 13
  },
  {
      "date": "2025-03-04",
      "solar": 416,
      "wind": 37,
      "bess": 60,
      "greenHydrogen": 17
  },
  {
      "date": "2025-03-05",
      "solar": 357,
      "wind": 42,
      "bess": 155,
      "greenHydrogen": 14
  },
  {
      "date": "2025-03-06",
      "solar": 278,
      "wind": 43,
      "bess": 145,
      "greenHydrogen": 16
  },
  {
      "date": "2025-03-07",
      "solar": 331,
      "wind": 24,
      "bess": 133,
      "greenHydrogen": 18
  },
  {
      "date": "2025-03-08",
      "solar": 202,
      "wind": 20,
      "bess": 184,
      "greenHydrogen": 20
  },
  {
      "date": "2025-03-09",
      "solar": 260,
      "wind": 45,
      "bess": 135,
      "greenHydrogen": 11
  },
  {
      "date": "2025-03-10",
      "solar": 262,
      "wind": 40,
      "bess": 152,
      "greenHydrogen": 20
  },
  {
      "date": "2025-03-11",
      "solar": 419,
      "wind": 41,
      "bess": 78,
      "greenHydrogen": 18
  },
  {
      "date": "2025-03-12",
      "solar": 293,
      "wind": 31,
      "bess": 100,
      "greenHydrogen": 12
  },
  {
      "date": "2025-03-13",
      "solar": 390,
      "wind": 48,
      "bess": 61,
      "greenHydrogen": 11
  },
  {
      "date": "2025-03-14",
      "solar": 377,
      "wind": 43,
      "bess": 107,
      "greenHydrogen": 11
  },
  {
      "date": "2025-03-15",
      "solar": 377,
      "wind": 29,
      "bess": 195,
      "greenHydrogen": 19
  },
  {
      "date": "2025-03-16",
      "solar": 265,
      "wind": 43,
      "bess": 123,
      "greenHydrogen": 19
  },
  {
      "date": "2025-03-17",
      "solar": 386,
      "wind": 29,
      "bess": 92,
      "greenHydrogen": 18
  },
  {
      "date": "2025-03-18",
      "solar": 342,
      "wind": 43,
      "bess": 171,
      "greenHydrogen": 14
  },
  {
      "date": "2025-03-19",
      "solar": 295,
      "wind": 36,
      "bess": 188,
      "greenHydrogen": 10
  },
  {
      "date": "2025-03-20",
      "solar": 361,
      "wind": 50,
      "bess": 118,
      "greenHydrogen": 15
  },
  {
      "date": "2025-03-21",
      "solar": 359,
      "wind": 47,
      "bess": 98,
      "greenHydrogen": 15
  },
  {
      "date": "2025-03-22",
      "solar": 249,
      "wind": 24,
      "bess": 107,
      "greenHydrogen": 12
  },
  {
      "date": "2025-03-23",
      "solar": 262,
      "wind": 21,
      "bess": 136,
      "greenHydrogen": 10
  },
  {
      "date": "2025-03-24",
      "solar": 396,
      "wind": 45,
      "bess": 113,
      "greenHydrogen": 14
  },
  {
      "date": "2025-03-25",
      "solar": 345,
      "wind": 36,
      "bess": 118,
      "greenHydrogen": 20
  },
  {
      "date": "2025-03-26",
      "solar": 359,
      "wind": 38,
      "bess": 200,
      "greenHydrogen": 19
  },
  {
      "date": "2025-03-27",
      "solar": 226,
      "wind": 27,
      "bess": 91,
      "greenHydrogen": 12
  },
  {
      "date": "2025-03-28",
      "solar": 253,
      "wind": 23,
      "bess": 174,
      "greenHydrogen": 13
  },
  {
      "date": "2025-03-29",
      "solar": 233,
      "wind": 38,
      "bess": 193,
      "greenHydrogen": 16
  },
  {
      "date": "2025-03-30",
      "solar": 254,
      "wind": 23,
      "bess": 180,
      "greenHydrogen": 11
  },
  {
      "date": "2025-03-31",
      "solar": 202,
      "wind": 23,
      "bess": 98,
      "greenHydrogen": 19
  },
  {
      "date": "2025-04-01",
      "solar": 423,
      "wind": 35,
      "bess": 92,
      "greenHydrogen": 19
  },
  {
      "date": "2025-04-02",
      "solar": 206,
      "wind": 28,
      "bess": 144,
      "greenHydrogen": 19
  },
  {
      "date": "2025-04-03",
      "solar": 401,
      "wind": 27,
      "bess": 156,
      "greenHydrogen": 14
  },
  {
      "date": "2025-04-04",
      "solar": 309,
      "wind": 35,
      "bess": 77,
      "greenHydrogen": 12
  },
  {
      "date": "2025-04-05",
      "solar": 363,
      "wind": 46,
      "bess": 193,
      "greenHydrogen": 20
  },
  {
      "date": "2025-04-06",
      "solar": 278,
      "wind": 43,
      "bess": 195,
      "greenHydrogen": 17
  },
  {
      "date": "2025-04-07",
      "solar": 302,
      "wind": 46,
      "bess": 55,
      "greenHydrogen": 16
  },
  {
      "date": "2025-04-08",
      "solar": 387,
      "wind": 43,
      "bess": 69,
      "greenHydrogen": 10
  },
  {
      "date": "2025-04-09",
      "solar": 319,
      "wind": 40,
      "bess": 63,
      "greenHydrogen": 11
  },
  {
      "date": "2025-04-10",
      "solar": 221,
      "wind": 39,
      "bess": 163,
      "greenHydrogen": 18
  },
  {
      "date": "2025-04-11",
      "solar": 342,
      "wind": 28,
      "bess": 140,
      "greenHydrogen": 17
  },
  {
      "date": "2025-04-12",
      "solar": 405,
      "wind": 20,
      "bess": 142,
      "greenHydrogen": 20
  },
  {
      "date": "2025-04-13",
      "solar": 443,
      "wind": 47,
      "bess": 67,
      "greenHydrogen": 10
  },
  {
      "date": "2025-04-14",
      "solar": 428,
      "wind": 47,
      "bess": 78,
      "greenHydrogen": 18
  },
  {
      "date": "2025-04-15",
      "solar": 318,
      "wind": 42,
      "bess": 160,
      "greenHydrogen": 15
  },
  {
      "date": "2025-04-16",
      "solar": 295,
      "wind": 50,
      "bess": 89,
      "greenHydrogen": 12
  },
  {
      "date": "2025-04-17",
      "solar": 249,
      "wind": 27,
      "bess": 154,
      "greenHydrogen": 13
  },
  {
      "date": "2025-04-18",
      "solar": 426,
      "wind": 29,
      "bess": 51,
      "greenHydrogen": 10
  },
  {
      "date": "2025-04-19",
      "solar": 251,
      "wind": 24,
      "bess": 74,
      "greenHydrogen": 10
  },
  {
      "date": "2025-04-20",
      "solar": 410,
      "wind": 38,
      "bess": 124,
      "greenHydrogen": 20
  },
  {
      "date": "2025-04-21",
      "solar": 354,
      "wind": 44,
      "bess": 149,
      "greenHydrogen": 17
  },
  {
      "date": "2025-04-22",
      "solar": 266,
      "wind": 25,
      "bess": 177,
      "greenHydrogen": 10
  },
  {
      "date": "2025-04-23",
      "solar": 314,
      "wind": 39,
      "bess": 169,
      "greenHydrogen": 15
  },
  {
      "date": "2025-04-24",
      "solar": 379,
      "wind": 22,
      "bess": 193,
      "greenHydrogen": 12
  },
  {
      "date": "2025-04-25",
      "solar": 245,
      "wind": 28,
      "bess": 109,
      "greenHydrogen": 16
  },
  {
      "date": "2025-04-26",
      "solar": 387,
      "wind": 22,
      "bess": 87,
      "greenHydrogen": 14
  },
  {
      "date": "2025-04-27",
      "solar": 329,
      "wind": 32,
      "bess": 167,
      "greenHydrogen": 10
  },
  {
      "date": "2025-04-28",
      "solar": 268,
      "wind": 41,
      "bess": 146,
      "greenHydrogen": 20
  },
  {
      "date": "2025-04-29",
      "solar": 443,
      "wind": 26,
      "bess": 75,
      "greenHydrogen": 13
  },
  {
      "date": "2025-04-30",
      "solar": 243,
      "wind": 26,
      "bess": 71,
      "greenHydrogen": 17
  },
  {
      "date": "2025-05-01",
      "solar": 333,
      "wind": 31,
      "bess": 55,
      "greenHydrogen": 19
  },
  {
      "date": "2025-05-02",
      "solar": 387,
      "wind": 29,
      "bess": 51,
      "greenHydrogen": 17
  },
  {
      "date": "2025-05-03",
      "solar": 233,
      "wind": 46,
      "bess": 179,
      "greenHydrogen": 14
  },
  {
      "date": "2025-05-04",
      "solar": 245,
      "wind": 43,
      "bess": 114,
      "greenHydrogen": 20
  },
  {
      "date": "2025-05-05",
      "solar": 215,
      "wind": 50,
      "bess": 149,
      "greenHydrogen": 10
  },
  {
      "date": "2025-05-06",
      "solar": 242,
      "wind": 39,
      "bess": 96,
      "greenHydrogen": 20
  },
  {
      "date": "2025-05-07",
      "solar": 245,
      "wind": 38,
      "bess": 199,
      "greenHydrogen": 19
  },
  {
      "date": "2025-05-08",
      "solar": 426,
      "wind": 24,
      "bess": 130,
      "greenHydrogen": 14
  },
  {
      "date": "2025-05-09",
      "solar": 257,
      "wind": 42,
      "bess": 55,
      "greenHydrogen": 15
  },
  {
      "date": "2025-05-10",
      "solar": 366,
      "wind": 35,
      "bess": 75,
      "greenHydrogen": 14
  },
  {
      "date": "2025-05-11",
      "solar": 332,
      "wind": 25,
      "bess": 160,
      "greenHydrogen": 15
  },
  {
      "date": "2025-05-12",
      "solar": 389,
      "wind": 27,
      "bess": 134,
      "greenHydrogen": 20
  },
  {
      "date": "2025-05-13",
      "solar": 355,
      "wind": 27,
      "bess": 152,
      "greenHydrogen": 15
  },
  {
      "date": "2025-05-14",
      "solar": 246,
      "wind": 34,
      "bess": 117,
      "greenHydrogen": 10
  },
  {
      "date": "2025-05-15",
      "solar": 312,
      "wind": 31,
      "bess": 168,
      "greenHydrogen": 12
  },
  {
      "date": "2025-05-16",
      "solar": 407,
      "wind": 24,
      "bess": 112,
      "greenHydrogen": 12
  },
  {
      "date": "2025-05-17",
      "solar": 334,
      "wind": 41,
      "bess": 75,
      "greenHydrogen": 20
  },
  {
      "date": "2025-05-18",
      "solar": 320,
      "wind": 28,
      "bess": 98,
      "greenHydrogen": 15
  },
  {
      "date": "2025-05-19",
      "solar": 403,
      "wind": 28,
      "bess": 83,
      "greenHydrogen": 12
  },
  {
      "date": "2025-05-20",
      "solar": 272,
      "wind": 27,
      "bess": 86,
      "greenHydrogen": 20
  },
  {
      "date": "2025-05-21",
      "solar": 258,
      "wind": 24,
      "bess": 123,
      "greenHydrogen": 19
  },
  {
      "date": "2025-05-22",
      "solar": 267,
      "wind": 26,
      "bess": 102,
      "greenHydrogen": 19
  },
  {
      "date": "2025-05-23",
      "solar": 387,
      "wind": 21,
      "bess": 117,
      "greenHydrogen": 14
  },
  {
      "date": "2025-05-24",
      "solar": 402,
      "wind": 49,
      "bess": 170,
      "greenHydrogen": 16
  },
  {
      "date": "2025-05-25",
      "solar": 206,
      "wind": 42,
      "bess": 133,
      "greenHydrogen": 17
  },
  {
      "date": "2025-05-26",
      "solar": 208,
      "wind": 24,
      "bess": 131,
      "greenHydrogen": 13
  }
]

const chartConfig = {
  projects: {
    label: "Projects",
  },
  solar: {
    label: "Solar",
    color: "var(--chart-1)",
  },
  wind: {
    label: "Wind",
    color: "var(--chart-2)",
  },
  bess: {
    label: "BESS",
    color: "var(--chart-3)",
  },
  greenHydrogen: {
    label: "Green Hydrogen",
    color: "var(--chart-4)",
  },
} satisfies ChartConfig

export function DemoChart() {
  const [timeRange, setTimeRange] = React.useState("90d")

  const filteredData = chartData.filter((item) => {
    const date = new Date(item.date)
    const referenceDate = new Date("2025-05-26")
    let daysToSubtract = 90
    if (timeRange === "30d") {
      daysToSubtract = 30
    } else if (timeRange === "7d") {
      daysToSubtract = 7
    }
    const startDate = new Date(referenceDate)
    startDate.setDate(startDate.getDate() - daysToSubtract)
    return date >= startDate
  })

  return (
    <Card>
      <CardHeader className="flex items-center gap-2 space-y-0 border-b py-5 sm:flex-row">
        <div className="grid flex-1 gap-1 text-center sm:text-left">
          <CardTitle>Due Diligence Report</CardTitle>
        </div>
        <Select value={timeRange} onValueChange={setTimeRange}>
          <SelectTrigger
            className="w-[160px] rounded-lg sm:ml-auto"
            aria-label="Select a value"
          >
            <SelectValue placeholder="Last 3 months" />
          </SelectTrigger>
          <SelectContent className="rounded-xl">
            <SelectItem value="90d" className="rounded-lg">
              Last 3 months
            </SelectItem>
            <SelectItem value="30d" className="rounded-lg">
              Last 30 days
            </SelectItem>
            <SelectItem value="7d" className="rounded-lg">
              Last 7 days
            </SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="px-2 pt-4 sm:px-6 sm:pt-6">
        <ChartContainer
          config={chartConfig}
          className="aspect-auto h-[250px] w-full"
        >
          <AreaChart data={filteredData}>
            <defs>
              <linearGradient id="fillSolar" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="5%"
                  stopColor="var(--chart-1)"
                  stopOpacity={0.8}
                />
                <stop
                  offset="95%"
                  stopColor="var(--chart-1)"
                  stopOpacity={0.1}
                />
              </linearGradient>
              <linearGradient id="fillWind" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="5%"
                  stopColor="var(--chart-2)"
                  stopOpacity={0.8}
                />
                <stop
                  offset="95%"
                  stopColor="var(--chart-2)"
                  stopOpacity={0.1}
                />
              </linearGradient>
              <linearGradient id="fillBess" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="5%"
                  stopColor="var(--chart-3)"
                  stopOpacity={0.8}
                />
                <stop
                  offset="95%"
                  stopColor="var(--chart-3)"
                  stopOpacity={0.1}
                />
              </linearGradient>
              <linearGradient id="fillGreenHydrogen" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="5%"
                  stopColor="var(--chart-4)"
                  stopOpacity={0.8}
                />
                <stop
                  offset="95%"
                  stopColor="var(--chart-4)"
                  stopOpacity={0.1}
                />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={32}
              tickFormatter={(value) => {
                const date = new Date(value)
                return date.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })
              }}
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  labelFormatter={(value) => {
                    return new Date(value).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })
                  }}
                  indicator="dot"
                />
              }
            />
            <Area
              dataKey="greenHydrogen"
              type="natural"
              fill="url(#fillGreenHydrogen)"
              stroke="var(--color-greenHydrogen)"
              stackId="a"
            />
            <Area
              dataKey="bess"
              type="natural"
              fill="url(#fillBess)"
              stroke="var(--color-bess)"
              stackId="a"
            />
            <Area
              dataKey="wind"
              type="natural"
              fill="url(#fillWind)"
              stroke="var(--color-wind)"
              stackId="a"
            />
            <Area
              dataKey="solar"
              type="natural"
              fill="url(#fillSolar)"
              stroke="var(--color-solar)"
              stackId="a"
            />
            <ChartLegend content={<ChartLegendContent />} />
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
