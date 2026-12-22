  // State chrome leaves accepted records in place during a request or error.
  /** Names a failure for people: a missed deadline, data that changed under a page, an unreachable source, or the host's own message without the library prefix. */
  function gridFailure(failure,labels){
    if(!(failure instanceof Error)&&!(failure instanceof DOMException))return {kind:"failed",title:labels.gridLoadFailed,reason:String(failure||"")};
    const message=String(failure.message||"").replace(/^CanopyX:\s*/,"");
    if(failure.name==="TimeoutError")return {kind:"timeout",title:labels.gridTimedOut,reason:labels.gridTimedOutReason};
    if(gridDataChanged(failure))return {kind:"changed",title:labels.gridChanged,reason:labels.gridChangedReason};
    if(failure.name==="TypeError"&&/fetch|network|load failed/i.test(message))return {kind:"offline",title:labels.gridOffline,reason:labels.gridOfflineReason};
    return {kind:"failed",title:labels.gridLoadFailed,reason:message};
  }
  Object.assign(DataGrid.prototype,{
    /** Holds a few lines for the first rows, so the panel doesn't open at its full height and then shrink. Quiet bars stay hidden until the wait is noticeable. */
    reserveRows(quiet){
      this.host.classList.add("cx-grid-awaiting");this.notice.className="cx-grid-notice cx-initial-skeleton"+(quiet?" cx-skel-quiet":"");this.notice.replaceChildren();this.notice.hidden=false;this.host.insertBefore(this.notice,this.grid.nextSibling);
      for(let index=0;index<3;index++){const row=h("div","cx-skel");row.setAttribute("aria-hidden","true");
        for(const column of this.visibleColumns()){const cell=h("span"),bar=h("i");cell.style.flex=column.renderWidth||column.width;cell.appendChild(bar);row.appendChild(cell);}this.notice.appendChild(row);}
      // Fitted before this state paints; the resize observer would leave the panel at its bound for a frame or two.
      this.fitHeight();
    },
    setNotice(text,error){
      clearTimeout(this.gridLoadingTimer);this.notice.replaceChildren();this.notice.hidden=true;this.host.insertBefore(this.notice,this.grid);
      this.host.classList.remove("cx-grid-awaiting");
      // The empty state's button clears the query, so the query summary hides its own Clear all link only while that state shows.
      const summaryClear=this.queryChips?.querySelector('[data-cx-condition="clear"]');this.gridNoMatchesShown=false;if(summaryClear)summaryClear.hidden=false;
      if(!this.stateCleanup){this.stateCleanup=true;this.lifetime.signal.addEventListener("abort",()=>{clearTimeout(this.gridLoadingTimer);clearTimeout(this.gridSkeletonTimer);},{once:true});}
      // One announcement per message: a failure is an alert, and an empty result goes to the grid's live region, which is on the page before its text.
      this.notice.className="cx-grid-notice";this.notice.setAttribute("role",error?"alert":"status");
      if(this.pendingQuery&&!error){
        // Rows already in the page arrive within a frame or two, so that panel keeps the height it was given.
        const fetched=!this.snapshot&&(this.view.source.kind!=="inline"||!!this.view.source.url);if(fetched)this.reserveRows(true);
        const epoch=this.queryEpoch;this.gridLoadingTimer=setTimeout(()=>{
          if(this.destroyed||epoch!==this.queryEpoch||!this.pendingQuery)return;
          setText(this.live,this.stateSaid=this.labels.loading);this.notice.classList.remove("cx-skel-quiet");
          if(!this.snapshot&&!fetched)this.reserveRows();
        },150);return;
      }
      if(error){
        // Once an offset page finds newer data, the accepted rows can only be reloaded, whatever fails after it, until a query succeeds.
        // A cursor page retries its own step.
        const failure=gridFailure(text,this.labels);this.failureKind=failure.kind;this.notice.setAttribute("data-cx-failure",failure.kind);this.snapshotChanged||=failure.kind==="changed"&&!this.cursor;
        const retry=gridDecorateButton(gridButton(this.snapshotChanged?this.labels.gridReload:this.labels.gridRetry,()=>this.retry().catch(()=>{})),"retry",true);retry.classList.add("cx-grid-retry");
        // Without accepted rows the failure takes the body, so the panel never shows an empty table under a banner.
        if(!this.snapshot||!this.rowCount()){
          const title=h("h4"),reason=h("p"),actions=h("div","acts");title.setAttribute("aria-level","2");setText(title,failure.title);setBreakableText(reason,failure.reason);actions.appendChild(retry);
          this.notice.classList.add("cx-state","cx-state-failed");this.notice.append(title,reason,actions);this.host.classList.add("cx-grid-awaiting");this.host.insertBefore(this.notice,this.grid.nextSibling);
        }else{
          this.notice.classList.add("cx-banner");const message=h("div"),title=h("b"),detail=h("span","d");
          setText(title,failure.title);setBreakableText(detail,failure.reason);message.append(title,document.createTextNode(" "),detail);this.notice.append(message,retry);
        }
        this.notice.hidden=false;setText(this.live,"");this.fitHeight();return;
      }
      this.failureKind=null;this.notice.removeAttribute("data-cx-failure");
      const empty=!!this.snapshot&&(this.cursor?this.cursorWindow.end===this.pageOffset:this.snapshot.matched===0),query=this.acceptedQuery,filters=gridFilterCount(query),active=empty&&(!!query?.search||filters>0);
      this.gridNoMatchesShown=active;if(summaryClear)summaryClear.hidden=active;
      if(empty){
        const title=h("h4"),reason=h("p");this.notice.removeAttribute("role");this.notice.append(title,reason);
        this.host.classList.add("cx-grid-awaiting");this.notice.classList.add("cx-state");this.host.insertBefore(this.notice,this.grid.nextSibling);title.setAttribute("aria-level","2");setText(title,fill(active?this.labels.gridNoMatches:this.labels.gridEmpty,{noun:this.noun}));
        setText(reason,active?this.gridNoMatchesText(query.search,filters):this.view.emptyReason||this.labels.gridEmptyReason);
        if(active){const actions=h("div","acts");actions.appendChild(gridButton(filters?this.labels.gridClearAll:this.labels.gridClearSearch,()=>this.setQuery(gridQueryStart(this.queryForChange(true),{search:"",filters:[],filterGroup:undefined,tupleFilters:undefined})).catch(()=>{})));this.notice.appendChild(actions);}
        this.notice.hidden=false;setText(this.live,this.stateSaid=title.textContent+" "+reason.textContent);this.fitHeight();
      }else{
        // Rows are back: what was said about waiting for them or having none no longer holds. Other announcements stay.
        if(this.live.textContent===this.stateSaid)setText(this.live,"");
        if(text){setText(this.notice,text);this.notice.hidden=false;}
      }
    },
    /** Why no rows match: the search, the active filters, or both; filter counts use the page language's plural forms. */
    gridNoMatchesText(search,filters){
      if(!filters)return fill(this.labels.gridNoMatchesSearch,{noun:this.noun,search});
      const template=search?this.labels.gridNoMatchesSearchFilters:this.labels.gridNoMatchesFilters;
      return fill(plural(template,filters,this.lang),{noun:this.noun,search,count:numberFormat(this.lang).format(filters)});
    },
    paintGridSkeleton(element,row){
      if(row.status!=="loading"){element._skeleton?.remove();element._skeleton=null;return;}
      row.loadingAt??=performance.now();const wait=150-(performance.now()-row.loadingAt);
      if(wait>0){if(!this.gridSkeletonTimer)this.gridSkeletonTimer=setTimeout(()=>{this.gridSkeletonTimer=null;if(!this.destroyed){this.version++;this.scheduleRender();}},wait);return;}
      const cell=element._cells[0].cell;element._cells[0].text.data="";
      if(element._skeleton?.isConnected)return;
      const skeleton=element._skeleton=h("span","cx-skel");skeleton.setAttribute("aria-hidden","true");
      for(const column of this.cols){const span=h("span"),bar=h("i");span.style.width=column.renderWidth+"px";span.appendChild(bar);skeleton.appendChild(span);}cell.appendChild(skeleton);
    },
    buildGridStatus(){
      if(!this.view.statusBar)return;this.statusBar=h("div","cx-grid-status");this.statusCount=h("span");this.statusAggregates=h("span","agg");
      this.statusBar.setAttribute("role","status");this.statusBar.append(this.statusCount,this.statusAggregates);this.host.appendChild(this.statusBar);
    },
    async syncGridStatus(){
      if(!this.statusBar)return;const count=this.querySelection?this.querySelection.matched==null?null:Math.max(0,this.querySelection.matched-this.selectionExcluded.size):this.selected.size;
      const number=numberFormat(this.lang);gridCountLabel(this.statusCount,this.labels.gridStatusCount,{count:this.snapshot?.matched==null?"—":number.format(this.snapshot.matched),noun:this.noun,selected:count==null?"—":number.format(count)});
      const columns=this.columns.filter(column=>column.aggregatable&&column.exportable!==false),key=JSON.stringify([this.queryEpoch,this.snapshot?.revision,count,[...this.selected],this.querySelection?.query,[...(this.selectionExcluded||[])],columns.map(column=>column.id)]);
      if(key===this.statusAggregateKey)return;this.statusAggregateKey=key;this.statusAggregateController?.abort();this.statusAggregates.replaceChildren();
      if(!columns.length||count===0||!this.acceptedQuery)return;
      try{await loadGridFilterEditor();if(!this.destroyed&&this.statusAggregateKey===key)await this.calculateGridAggregates(columns);}
      catch(error){if(!this.destroyed&&this.statusAggregateKey===key)setText(this.statusAggregates,this.labels.gridNoData);}
    }
  });
