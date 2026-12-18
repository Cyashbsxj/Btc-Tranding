"""Restricted Python strategy evaluator; parses AST, never compiles or executes source."""
import ast
import json
import math
import operator as op
import time

_LIMIT_ROWS=500
_LIMIT_VALUE=1e14

class StrategyError(ValueError):
    def __init__(self, line, reason):
        super().__init__(f"line {line}: {reason}")
        self.line=line

class Returned(Exception):
    def __init__(self,value):self.value=value

class SandboxedStrategy:
    """Finite numeric subset. No import, attributes, filesystem, network or dynamic calls."""
    def __init__(self, source, mode):
        if mode not in ("indicator","condition","strategy"):
            raise StrategyError(1,"unknown output contract")
        if not isinstance(source,str) or len(source)>12000:
            raise StrategyError(1,"source exceeds 12,000 characters")
        self.mode=mode
        try: tree=ast.parse(source,mode="exec")
        except SyntaxError as e:raise StrategyError(e.lineno or 1,e.msg) from None
        except (MemoryError,RecursionError):raise StrategyError(1,"source is too complex") from None
        if len(list(ast.walk(tree)))>1400:
            raise StrategyError(1,"source is too complex")
        if len(tree.body)!=1 or type(tree.body[0]) is not ast.FunctionDef:
            raise StrategyError(1,"declare exactly one function: def "+mode+"(ctx)")
        func=tree.body[0]
        if func.name!=mode or func.decorator_list or func.returns or func.args.posonlyargs or [a.arg for a in func.args.args]!=["ctx"] or func.args.defaults or func.args.kwonlyargs or func.args.vararg or func.args.kwarg:
            raise StrategyError(func.lineno,"expected def "+mode+"(ctx)")
        if func.args.args[0].annotation:raise StrategyError(func.lineno,"annotations are not supported")
        allowed=(ast.Module,ast.FunctionDef,ast.arguments,ast.arg,ast.Return,ast.Assign,ast.AugAssign,ast.If,ast.For,ast.While,ast.Expr,ast.Pass,ast.Name,ast.Load,ast.Store,ast.Constant,
                 ast.Subscript,ast.Slice,ast.List,ast.Tuple,ast.Call,ast.BinOp,ast.UnaryOp,ast.BoolOp,ast.Compare,ast.IfExp,
                 ast.Add,ast.Sub,ast.Mult,ast.Div,ast.FloorDiv,ast.Mod,ast.USub,ast.UAdd,ast.Not,ast.And,ast.Or,
                 ast.Eq,ast.NotEq,ast.Lt,ast.LtE,ast.Gt,ast.GtE)
        for item in ast.walk(tree):
            if not isinstance(item,allowed) or (isinstance(item,ast.Name) and (item.id.startswith("_") or len(item.id)>40)):
                raise StrategyError(getattr(item,'lineno',func.lineno),type(item).__name__+" is not supported")
        self.body=func.body

    def run(self, ctx, *, max_steps=12000, seconds=.15):
        data=self.data(ctx)
        if not 1<=max_steps<=30000 or not 0<seconds<=1:
            raise StrategyError(1,"invalid sandbox budget")
        current=Runner(data,max_steps,seconds)
        try:
            current.block(self.body)
        except Returned as e:
            value=e.value
            if self.mode=="condition" and type(value) is bool:return value
            if self.mode=="strategy" and type(value) is int and value in (-1,0,1):return value
            if self.mode=="indicator":return current.number(value,self.body[-1])
            raise StrategyError(self.body[-1].lineno,"invalid output: expect boolean or -1/0/1")
        raise StrategyError(self.body[-1].lineno,"function finished without output")

    @staticmethod
    def data(ctx):
        sizes=[0]
        def walk(v,depth=0):
            sizes[0]+=1
            if depth>4 or sizes[0]>5500:raise StrategyError(1,"input exceeds sandbox limits")
            if type(v) in (int,float):
                if abs(v)<=_LIMIT_VALUE and math.isfinite(v):return v
                raise StrategyError(1,"non-finite market data")
            if type(v) is bool or v is None:return v
            if type(v) is str and len(v)<=64:return v
            if type(v) in (list,tuple) and len(v)<=_LIMIT_ROWS:return tuple(walk(x,depth+1) for x in v)
            if type(v) is dict and len(v)<=50 and all(type(k) is str and len(k)<=64 and not k.startswith("_") for k in v):
                return {k:walk(x,depth+1) for k,x in v.items()}
            raise StrategyError(1,"unsupported input")
        return walk(ctx)

class Runner:
    num_ops={ast.Add:op.add,ast.Sub:op.sub,ast.Mult:op.mul,ast.Div:op.truediv,ast.FloorDiv:op.floordiv,ast.Mod:op.mod}
    cmp_ops={ast.Eq:op.eq,ast.NotEq:op.ne,ast.Lt:op.lt,ast.LtE:op.le,ast.Gt:op.gt,ast.GtE:op.ge}

    def __init__(self,ctx,steps,seconds):
        self.env={"ctx":ctx};self.steps=steps;self.deadline=time.monotonic()+seconds

    def tick(self,n):
        self.steps-=1
        if self.steps<0 or time.monotonic()>self.deadline:raise StrategyError(n.lineno,"execution budget exceeded")

    def number(self,v,n):
        if type(v) not in (int,float) or abs(v)>_LIMIT_VALUE or not math.isfinite(v):
            raise StrategyError(n.lineno,"expected a bounded number")
        return v

    def index(self,v,n):
        if type(v) is not int or abs(v)>_LIMIT_ROWS*8:raise StrategyError(n.lineno,"invalid index")
        return v

    def assign(self,n,v):
        if not isinstance(n,ast.Name) or n.id=="ctx":
            raise StrategyError(n.lineno,"assignment requires a local variable")
        if len(self.env)>=80 and n.id not in self.env:raise StrategyError(n.lineno,"too many local variables")
        self.env[n.id]=v

    def block(self,body):
        for n in body:
            self.tick(n)
            if isinstance(n,ast.Return):
                raise Returned(self.expr(n.value) if n.value else None)
            if isinstance(n,ast.Assign) and len(n.targets)==1:self.assign(n.targets[0],self.expr(n.value))
            elif isinstance(n,ast.AugAssign):
                self.assign(n.target,self.numeric(n,self.expr(n.target),self.expr(n.value)))
            elif isinstance(n,ast.If):self.block(n.body if self.expr(n.test) else n.orelse)
            elif isinstance(n,ast.For):
                seq=self.expr(n.iter)
                if not isinstance(seq,(tuple,range)) or len(seq)>_LIMIT_ROWS:
                    raise StrategyError(n.lineno,"for requires a bounded numeric sequence")
                for v in seq:
                    self.tick(n);self.assign(n.target,v);self.block(n.body)
                self.block(n.orelse)
            elif isinstance(n,ast.While):
                while self.expr(n.test):
                    self.tick(n);self.block(n.body)
                self.block(n.orelse)
            elif isinstance(n,ast.Expr):self.expr(n.value)
            elif not isinstance(n,ast.Pass):raise StrategyError(n.lineno,"unsupported statement")

    def numeric(self,n,a,b):
        try:
            r=self.num_ops[type(n.op)](self.number(a,n),self.number(b,n))
        except (KeyError,ArithmeticError):raise StrategyError(n.lineno,"invalid arithmetic") from None
        return self.number(r,n)

    def expr(self,n):
        self.tick(n)
        if isinstance(n,ast.Constant):
            v=n.value
            if type(v) is str and len(v)<=64 and not v.startswith("_") or type(v) is bool or v is None:return v
            return self.number(v,n)
        if isinstance(n,ast.Name):
            if n.id in self.env:return self.env[n.id]
            raise StrategyError(n.lineno,"unknown name "+n.id)
        if isinstance(n,(ast.Tuple,ast.List)):
            if len(n.elts)>_LIMIT_ROWS:raise StrategyError(n.lineno,"list is too large")
            return tuple(self.expr(v) for v in n.elts)
        if isinstance(n,ast.Subscript):
            data=self.expr(n.value); selector=n.slice
            if not isinstance(data,(dict,tuple,range)):raise StrategyError(n.lineno,"unsupported indexing")
            if isinstance(selector,ast.Slice):
                if isinstance(data,dict):raise StrategyError(n.lineno,"cannot slice keyed data")
                idx=slice(*[self.index(self.expr(x),n) if x is not None else None for x in (selector.lower,selector.upper,selector.step)])
            else:idx=self.expr(selector);idx=idx if isinstance(data,dict) and type(idx) is str else self.index(idx,n)
            try:return data[idx]
            except (IndexError,KeyError,TypeError,ValueError):raise StrategyError(n.lineno,"required input is missing or out of range") from None
        if isinstance(n,ast.BinOp):return self.numeric(n,self.expr(n.left),self.expr(n.right))
        if isinstance(n,ast.IfExp):return self.expr(n.body if self.expr(n.test) else n.orelse)
        if isinstance(n,ast.UnaryOp):
            v=self.expr(n.operand)
            if isinstance(n.op,ast.Not):return not v
            x=self.number(v,n);return -x if isinstance(n.op,ast.USub) else x
        if isinstance(n,ast.BoolOp):
            v=None
            for x in n.values:
                v=self.expr(x)
                if bool(v)!=isinstance(n.op,ast.And):return v
            return v
        if isinstance(n,ast.Compare):
            a=self.expr(n.left)
            for fn,b in zip(n.ops,n.comparators):
                b=self.expr(b)
                if type(a) not in (int,float,str,bool,type(None)) or type(b) not in (int,float,str,bool,type(None)):
                    raise StrategyError(n.lineno,"comparison operands must be scalar")
                try:yes=self.cmp_ops[type(fn)](a,b)
                except (TypeError,KeyError):raise StrategyError(n.lineno,"invalid comparison") from None
                if not yes:return False
                a=b
            return True
        if isinstance(n,ast.Call):
            if not isinstance(n.func,ast.Name) or n.keywords:raise StrategyError(n.lineno,"call not supported")
            k=n.func.id;a=[self.expr(v) for v in n.args]
            if k=="range" and 1<=len(a)<=3:
                try:r=range(*[self.index(v,n) for v in a])
                except ValueError:raise StrategyError(n.lineno,"invalid range") from None
                if len(r)>_LIMIT_ROWS:raise StrategyError(n.lineno,"range is too large")
                return r
            if len(a)==1 and k=="len" and isinstance(a[0],(tuple,range)):return len(a[0])
            if k=="abs" and len(a)==1:return abs(self.number(a[0],n))
            if k in ("sum","min","max","mean") and len(a)==1 and isinstance(a[0],(tuple,range)) and a[0]:
                vals=[self.number(v,n) for v in a[0]]
                v={"sum":sum,"min":min,"max":max,"mean":lambda x:sum(x)/len(x)}[k](vals)
                return self.number(v,n)
            raise StrategyError(n.lineno,"unsupported function: "+k)
        raise StrategyError(n.lineno,"unsupported expression")

