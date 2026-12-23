"""Run check(page, url) against v1 on an isolated page and disposable server."""


POSITION = """()=>{
    let seed=4;
    const r=GD.drill({level:9,tribute:'double',role:'give'},
        ()=>((seed=seed*16807%2147483647)/2147483647));
    // The payer deliberately chooses a different suit from the first maximum.
    const options=GD.tributeOptions(r.initial[0],r.level);
    r.tributeCard=options.find(id=>GD.suit(id)!==GD.suit(options[0]));
    if(r.tributeCard==null)throw Error('Expected a tied tribute');
    for(const {to} of GD.begin(r).pending)
        r.returns.push({to,card:GD.returnOptions(r.initial[to],r.level).at(-1)});
    const game=GD.begin(r);
    while(!game.result){
        const move=GD.choose(GD.view(game),'standard');
        GD.step(game,move,300,game.turn===0?'human':'standard');
    }
    Object.assign(r,{first:game.first,exchanges:game.exchanges,resist:game.resist,
        revision:1,strength:'standard',marks:[3,12],ended:Date.now()});
    GD.validateRecord(r);
    localStorage.setItem('gd.archive',JSON.stringify([r]));
    return r;
}"""


# Build the expected view directly from the original absolute seat. This never
# uses the rotation helper under test. Opening decisions show pre-exchange cards.
BOARD = """([r,seat,step,focus])=>{
    const game=GD.restore(r,focus&&step?step-1:step);
    const label=id=>('♠♥♣♦'[GD.suit(id)]||'')+GD.face(GD.rank(id));
    const expected=(step?game.hands:r.initial)[seat].map(label).sort();
    const actual=Array.from(document.querySelectorAll('.hand .card'),
        el=>el.title.split(' ')[0]).sort();
    const p=r.exchanges.find(x=>x.from===seat||x.to===seat),pay=p.from===seat;
    const tokens=Array.from(document.querySelectorAll('.exchange-replay .face-token'),
        el=>el.textContent);
    return {expected,actual,tokens,verb:pay?'进贡':'还贡',
        exchange:(pay?[p.card,p.back]:[p.back,p.card]).map(label)};
}"""


def check(page, url):
    errors = []

    def on_error(error):
        errors.append(str(error))

    def button(action):
        return page.locator(f'button[data-action="{action}"]:visible').first

    def click(action):
        button(action).click(timeout=8000)

    def select(seat):
        picker = page.locator("#review-seat")
        picker.select_option(str(seat))
        picker.evaluate("el=>el.blur()")

    def board(seat, step, focus):
        assert page.locator("#review-seat").input_value() == str(seat)
        assert page.locator("#step-picker input").input_value() == str(step)
        mode = "review-focus" if focus else "review-steps"
        assert "chosen" in button(mode).get_attribute("class").split()
        row = f"focus-{step-1}" if focus and step else f"jump-{step}"
        assert page.locator(".steps .current").get_attribute("data-action") == row
        data = page.evaluate(BOARD, [record, seat, step, focus])
        assert data["actual"] == data["expected"], (seat, step, data)
        if step == 0:
            assert data["verb"] in page.locator(".exchange-replay h2").inner_text()
            assert data["tokens"] == data["exchange"]
        elif focus:
            assert record["actions"][step-1]["seat"] == seat
        else:
            assert page.locator("#scrub").input_value() == str(step)

    page.on("pageerror", on_error)
    try:
        page.goto(url)
        button("nav-library").wait_for(timeout=8000)
        record = page.evaluate(POSITION)
        page.reload()
        click("nav-library")
        click("review-" + record["id"])
        assert page.locator("#review-seat option").count() == 4
        click("review-steps")
        click("jump-13")
        for seat in [1, 3, 2, 0]:
            select(seat)
            board(seat, 13, False)

        click("jump-0")
        for seat in [2, 1, 3, 0]:
            select(seat)
            board(seat, 0, False)

        click("review-focus")
        for seat in range(4):
            select(seat)
            board(seat, 0, True)
            steps = [i+1 for i, a in enumerate(record["actions"]) if a["seat"] == seat]
            rows = page.locator(".steps .focus-item").evaluate_all(
                "els=>els.map(el=>Number(el.dataset.action.slice(6))+1)")
            assert rows == steps
            for key, step in (("ArrowDown", steps[0]), ("ArrowDown", steps[1]),
                              ("ArrowUp", steps[0]), ("ArrowUp", 0)):
                page.keyboard.press(key)
                board(seat, step, True)

        # Switch while looking at a decision, then resume all-actions playback
        # at that same global action, now showing the position after the play.
        page.keyboard.press("ArrowDown")
        last = int(page.locator("#step-picker input").input_value())
        select(1)
        next_step = next(i+1 for i, a in enumerate(record["actions"])
                         if i+1 >= last and a["seat"] == 1)
        board(1, next_step, True)
        click("review-steps")
        board(1, next_step, False)
        select(0)
        board(0, next_step, False)
        click("show-library")
        click("review-" + record["id"])
        board(0, next(i+1 for i, a in enumerate(record["actions"]) if a["seat"] == 0), True)
        assert page.evaluate("JSON.parse(localStorage.getItem('gd.archive'))") == [record]
        assert not errors, errors
        print("All four review seats, exchanges, global steps and focused keyboard navigation passed")
    finally:
        page.remove_listener("pageerror", on_error)
