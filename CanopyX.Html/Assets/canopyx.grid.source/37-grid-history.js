  // ---------- history presenters (the history part, 51-grid-history-part.js): status strips and sparklines ----------
  function gridHistoryTone(point,options) {
    return point.state==null&&point.value==null?"none":gridPresenterTone(options,point.value,point.tone||"success");
  }
  function gridRenderHistory(grid,column,options,cell,element,text) {
    const series=gridSeries(cell),width=Math.max(2,(column.renderWidth||column.width)-24);
    if(!series.length){const missing=h("span","p-missing");setText(missing,"—");element.appendChild(missing);return;}
    const title=point=>point.period+": "+(point.state??(point.value==null?grid.labels.gridNoData:String(point.value)));
    if(options.kind==="statusStrip") {
      const strip=h("span","p-strip");strip.setAttribute("role","img");strip.setAttribute("aria-label",column.title+": "+text);
      const capacity=Math.max(1,Math.floor((width+1)/3)),bucketSize=Math.max(1,Math.ceil(series.length/capacity)),buckets=[];
      for(let start=0;start<series.length;start+=bucketSize){
        const points=series.slice(start,start+bucketSize);let worst=points[0];
        for(const point of points)if((GRID_TONE_RANK[gridHistoryTone(point,options)]??2)>(GRID_TONE_RANK[gridHistoryTone(worst,options)]??2))worst=point;
        buckets.push({points,worst});
      }
      const segment=Math.max(2,Math.min(6,(width-buckets.length+1)/buckets.length));
      for(const {points,worst}of buckets){const tone=gridHistoryTone(worst,options),item=h("i",tone);item.style.width=segment+"px";
        item.title=points.length===1?title(worst):fill(grid.labels.gridPeriodRange,{from:points[0].period,to:points[points.length-1].period,state:worst.state??(worst.value==null?grid.labels.gridNoData:String(worst.value))});
        item.setAttribute("data-cx-periods",String(points.length));item.setAttribute("aria-hidden","true");toneColors(item,toneOf(tone));strip.appendChild(item);}
      element.appendChild(strip);return;
    }
    if(options.kind==="sparklineBars"&&options.slots) {
      // Run history: one slot per recent period. Missing runs keep a faint baseline; danger runs stand at least two thirds tall.
      const box=h("span","p-spark p-slots"),points=series.slice(-Math.max(1,Math.floor(width/6))),numbers=points.map(point=>point.value).filter(value=>typeof value==="number");
      const low=options.minimum??Math.min(0,...numbers),high=options.scaleMaximum??Math.max(low,...numbers);
      box.setAttribute("role","img");box.setAttribute("aria-label",column.title+": "+text);
      for(const point of points){const tone=gridHistoryTone(point,options),run=tone!=="none",item=h("i",run?tone:"empty");item.title=title(point);
        if(run){item.style.height=Math.max(3,typeof point.value==="number"?(point.value-low)/(high-low||1)*20:0,tone==="danger"?14:0)+"px";toneColors(item,toneOf(tone));}
        box.appendChild(item);}
      element.appendChild(box);return;
    }
    const values=series.filter(point=>typeof point.value==="number");
    if(!values.length){setText(element,"—");element.classList.add("p-missing");return;}
    const minimum=options.minimum??Math.min(0,...values.map(point=>point.value)),maximum=options.scaleMaximum??Math.max(...values.map(point=>point.value));
    const fraction=value=>Math.max(0,Math.min(1,(value-minimum)/(maximum-minimum||1)));
    const worse=(point,previousPoint)=>{
      const rank=GRID_TONE_RANK[gridHistoryTone(point,options)]??2,previous=GRID_TONE_RANK[gridHistoryTone(previousPoint,options)]??2;
      return rank>previous||rank===previous&&(options.higherIsGood?point.value<previousPoint.value:point.value>previousPoint.value);
    };
    let markedAt=values.length-1;
    if(options.mark!=="last")for(let i=0;i<values.length;i++)if(worse(values[i],values[markedAt]))markedAt=i;
    if(options.kind==="sparklineBars") {
      const box=h("span","p-spark"),size=Math.max(1,Math.ceil(values.length/Math.max(1,Math.floor(width/6))));
      box.setAttribute("role","img");box.setAttribute("aria-label",column.title+": "+text);
      for(let start=0;start<values.length;start+=size){const points=values.slice(start,start+size);let point=points[0];for(const sample of points)if(worse(sample,point))point=sample;
        const item=h("i",gridHistoryTone(point,options));item.style.height=Math.max(2,fraction(point.value)*20)+"px";
        item.title=points.length===1?title(point):fill(grid.labels.gridPeriodRange,{from:points[0].period,to:points[points.length-1].period,state:point.state??String(point.value)});
        if(markedAt>=start&&markedAt<start+points.length)item.classList.add("cx-history-mark");toneColors(item,toneOf(gridHistoryTone(point,options)));box.appendChild(item);}element.appendChild(box);
    } else {
      const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),line=document.createElementNS(ns,"polyline"),mark=document.createElementNS(ns,"circle");
      svg.classList.add("p-line");svg.setAttribute("width","96");svg.setAttribute("height","22");svg.setAttribute("viewBox","0 0 96 22");svg.setAttribute("role","img");
      svg.setAttribute("aria-label",column.title+": "+text);const xy=(point,index)=>[values.length===1?48:1+index/(values.length-1)*94,20-fraction(point.value)*18];
      line.setAttribute("points",values.map((point,index)=>xy(point,index).join(",")).join(" "));const marked=values[markedAt],[x,y]=xy(marked,markedAt);
      mark.setAttribute("cx",String(x));mark.setAttribute("cy",String(y));mark.setAttribute("r","2.2");mark.classList.add(gridHistoryTone(marked,options));
      const tooltip=document.createElementNS(ns,"title");setText(tooltip,title(marked));mark.appendChild(tooltip);svg.append(line,mark);element.appendChild(svg);
    }
  }
