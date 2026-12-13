import type { Post } from "./schema";
import { days } from "./dates";

type Example = {
    title: string;
    handle: string;
    description: string;
    image: string;
    posts: [number, string, string, number][];
};
const examples: Example[] = [
    {
        handle: "rio",
        title: "Verilog in Minecraft",
        description:
            "I’m building a compiler that turns Verilog into redstone circuits. The goal is a little computer you can walk through.",
        image: "minecraft-verilog.jpg",
        posts: [
            [
                0,
                "20:10",
                "got the compiler to place exactly one block. behold, a very expensive way to place dirt.",
                2,
            ],
            [
                1,
                "13:25",
                "the parser understands wires now. it also thinks every wire is named wire.",
                1,
            ],
            [1, "10:47", "wrote a tiny parser for the one line of verilog i need to test this.", 2],
            [
                2,
                "18:12",
                "ran the same file twice and got the same circuit both times. i’ll take it.",
                3,
            ],
            [
                3,
                "21:08",
                "made a NOT gate! you can flip a lever in the game and watch the torch turn off.",
                2,
            ],
            [5, "14:26", "two levers, one lamp, and a working XOR gate. halfway to an adder.", 1],
            [
                7,
                "22:42",
                "my generated adder just got 3 + 5 right. i am unreasonably happy about this.",
                4,
            ],
            [7, "16:16", "1 + 1 gives me zero. turns out i forgot to connect the carry wire.", 2],
            [
                7,
                "11:07",
                "built a little test rig with two rows of levers for inputs and four lamps for the answer.",
                1,
            ],
            [
                8,
                "20:51",
                "tested every pair of four-bit numbers overnight. the sheep in this world have seen some things.",
                3,
            ],
            [
                10,
                "19:32",
                "saved a bit in a loop of repeaters. it survives as long as i stay close enough to keep the chunk loaded.",
                2,
            ],
            [
                11,
                "18:28",
                "the compiler used to run two wires through the same block. gave it a rule to build a little bridge when they cross.",
                2,
            ],
            [
                12,
                "21:06",
                "i can write a byte to memory! when i read it back i get 255. every single time.",
                5,
            ],
            [
                13,
                "23:42",
                "eight bits in, eight bits out. it took five hours to find one backwards repeater, but the RAM finally works.",
                3,
            ],
        ],
    },
    {
        handle: "pip",
        title: "Pen plotter",
        description: "A second life for an old 3D printer. I want to draw my own postcards.",
        image: "plotter.jpg",
        posts: [
            [0, "15:31", "found a printer with a dead hot end. perfect.", 2],
            [2, "20:23", "first wobbly line!", 0],
            [
                7,
                "14:23",
                "added a spring to the pen holder so it can follow the surface of the paper.",
                1,
            ],
            [
                10,
                "20:02",
                "changed the pen lift height and it stopped dragging ink across the page.",
                3,
            ],
            [13, "22:20", "all four corners finally meet! i think it’s ready for a postcard.", 2],
        ],
    },
    {
        handle: "mav",
        title: "A drawing a day",
        description: "Drawing little scenes on a tablet over break.",
        image: "art-mav.jpg",
        posts: [
            [1, "12:00", "started with a handful of thumbnails.", 1],
            [4, "15:05", "testing out some new brushes.", 0],
            [7, "21:34", "filled a page with hands.", 1],
            [13, "20:08", "finally figured out how i want to do the lighting on this one.", 2],
        ],
    },
    {
        handle: "sol",
        title: "Tiny worlds",
        description: "A game about exploring a very small world.",
        image: "gameplay.jpg",
        posts: [
            [3, "18:45", "the camera follows you now!", 1],
            [7, "14:21", "built a second level in the editor.", 0],
            [11, "15:40", "the door remembers you opened it.", 2],
            [
                13,
                "19:22",
                "you can play all the way through the first two levels without getting stuck.",
                2,
            ],
        ],
    },
    {
        handle: "lin",
        title: "Shader notebook",
        description: "Learning to describe light with code.",
        image: "shader-graph.png",
        posts: [
            [2, "12:38", "my first procedural texture.", 1],
            [6, "15:33", "working on the color ramp today.", 1],
            [9, "22:00", "connected the graph to a time input.", 0],
            [12, "14:39", "a slow sunset using just two colors.", 0],
        ],
    },
];

// Shared fixtures for the local seed and unconfigured, read-only Vercel previews.
export function demoData() {
    return examples.map(({ title, handle, description, image, posts }, i) => {
        const thread = "90000000000000000" + i;
        const created = Date.parse(days[posts[0][0]] + "T10:00:00-05:00");
        const events = posts.map(([index, time, content, replies], j): Post => {
            const day = days[index];
            return {
                thread,
                day,
                posted: Date.parse(day + "T" + time + ":00-05:00"),
                message: thread + String(j).padStart(2, "0"),
                content,
                replies,
                attachments:
                    (index === 7 && posts[j - 1]?.[0] !== 7) || j === posts.length - 1
                        ? [{ url: "/images/" + image, type: "image", alt: title }]
                        : [],
            };
        });
        return {
            project: { title, handle, thread, description, created, coverVersion: 0, url: null },
            posts: events.sort((a, b) => b.posted - a.posted),
        };
    });
}
